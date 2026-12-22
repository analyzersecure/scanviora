import type { FastifyInstance, FastifyReply } from 'fastify';
import { fromNodeHeaders } from 'better-auth/node';
import {
  auth,
  googleAuthAvailable,
  emailDeliveryAvailable,
  emailVerificationRequired,
  verifyEmailDeliveryConnection,
} from './auth';
import { loginAttemptGuard } from './loginAttempts';

function loginAttemptKey(body: unknown, ip: string) {
  if (!body || typeof body !== 'object' || !('email' in body)) return null;
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  return email ? `${ip}:${email}` : null;
}

function sendRateLimit(reply: FastifyReply, retryAfter: number) {
  reply.header('Cache-Control', 'no-store');
  reply.header('X-Retry-After', String(retryAfter));
  return reply.code(429).send({ message: 'Too many sign-in attempts. Please try again later.' });
}

export function registerScanvioraAuthRoutes(app: FastifyInstance) {
  // The catch-all uses exactly the documented Better Auth / Fastify bridge.
  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(request, reply) {
      if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') {
        return reply.code(503).send({ error: 'Authentication phase 1 is not enabled.' });
      }
      try {
        const isEmailSignIn = request.method === 'POST' && request.url.split('?')[0] === '/api/auth/sign-in/email';
        const attemptKey = isEmailSignIn ? loginAttemptKey(request.body, request.ip) : null;
        if (attemptKey) {
          const retryAfter = loginAttemptGuard.retryAfter(attemptKey);
          if (retryAfter > 0) return sendRateLimit(reply, retryAfter);
        }
        const emailCodePath = request.url.split('?')[0];
        const sendsEmailCode = request.method === 'POST' && (
          emailCodePath === '/api/auth/email-otp/send-verification-otp'
          || emailCodePath === '/api/auth/email-otp/request-password-reset'
        );
        if (sendsEmailCode && !(await verifyEmailDeliveryConnection())) {
          return reply.code(503).send({
            message: 'Почтовый сервер сейчас недоступен. Проверьте подключение к интернету и попробуйте ещё раз.',
          });
        }
        const base = process.env.BETTER_AUTH_URL || 'http://127.0.0.1:5173';
        const headers = fromNodeHeaders(request.headers);
        const requestUrl = new URL(request.url, base);
        const forwarded = new Request(requestUrl, {
          method: request.method,
          headers,
          ...(request.method !== 'GET' && request.method !== 'HEAD'
            ? { body: request.body == null ? undefined : JSON.stringify(request.body) }
            : {}),
        });
        const response = await auth.handler(forwarded);
        reply.code(response.status);
        response.headers.forEach((value, name) => {
          if (name.toLowerCase() !== 'set-cookie') reply.header(name, value);
        });
        const cookies = response.headers.getSetCookie();
        if (cookies.length) reply.header('set-cookie', cookies);
        const responseBody = await response.text();
        if (attemptKey && response.status === 401) {
          const failed = loginAttemptGuard.recordFailure(attemptKey);
          if (failed.blockedFor > 0) return sendRateLimit(reply, failed.blockedFor);
        } else if (attemptKey && (response.ok || response.status === 403)) {
          loginAttemptGuard.recordSuccess(attemptKey);
        }
        return reply.send(responseBody);
      } catch (error) {
        request.log.error({ err: error }, 'Better Auth handler failed');
        return reply.code(500).send({error: 'Authentication request failed.'});
      }
    },
  });
  app.get('/api/auth-status', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    if (process.env.SCANVIORA_AUTH_PHASE1 !== '1') {
      return reply.code(503).send({enabled:false});
    }
    const session = await auth.api.getSession({headers: fromNodeHeaders(request.headers)});
    const verifiedIdentity = !!session?.session && !!session?.user?.id
      && (!emailVerificationRequired || session.user.emailVerified === true);
    return reply.send({ enabled:true, authenticated:verifiedIdentity, user: verifiedIdentity ? session?.user : null, googleEnabled: googleAuthAvailable, emailDeliveryEnabled: emailDeliveryAvailable, emailVerificationRequired });
  });
}
