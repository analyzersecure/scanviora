/** Local-single-user development access. No user-supplied admin password.
 * NEVER enable as production/enterprise authentication: there is no user identity.
 */
import type { FastifyRequest } from 'fastify';

export function allowLocalSingleUser(req: FastifyRequest): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  const ip = String(req.ip ?? '').replace(/^::ffff:/, '');
  if (ip !== '127.0.0.1' && ip !== '::1') return false;
  // Reject requests routed through public reverse proxies, even on same host.
  if (req.headers['x-forwarded-for'] || req.headers.forwarded || req.headers['x-real-ip']) return false;
  const serverHost = String(req.headers.host ?? '').toLowerCase();
  if (serverHost !== '127.0.0.1:3001' && serverHost !== 'localhost:3001') return false;
  const origin = req.headers.origin;
  if (origin !== undefined) {
    if (typeof origin !== 'string') return false;
    try {
      const target = new URL(origin);
      if (target.protocol !== 'http:') return false;
      if (target.hostname !== '127.0.0.1' && target.hostname !== 'localhost') return false;
      // Vite default port and fallback ports. Deliberately small allowlist.
      if (!/^51(?:7[3-9]|8[0-9]|9[0-9])$/.test(target.port)) return false;
    } catch { return false; }
  }
  return true;
}
