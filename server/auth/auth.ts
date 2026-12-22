import 'dotenv/config';
import type { IncomingHttpHeaders } from 'node:http';
import { betterAuth } from 'better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import { emailOTP } from 'better-auth/plugins';
import { Pool } from 'pg';
import { createSmtpTransport } from './smtpTransport';

// PHASE 1 ONLY: Better Auth stores accounts in PostgreSQL schema "auth".
// None of the Scanviora business data is readable through these routes.
const secret = process.env.BETTER_AUTH_SECRET ?? '';
if (secret.length < 32) {
  throw new Error('BETTER_AUTH_SECRET must contain at least 32 random characters.');
}
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL must be set before configuring auth.');
}

const requireVerification = process.env.SCANVIORA_REQUIRE_EMAIL_VERIFICATION === '1';
const smtpUrl = process.env.SCANVIORA_SMTP_URL;
const fromAddress = process.env.SCANVIORA_MAIL_FROM;
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim();
const googleClientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
const googleReady = Boolean(googleClientId && googleClientSecret);
export const googleAuthAvailable = googleReady;
export const emailDeliveryAvailable = Boolean(smtpUrl && fromAddress);
export const emailVerificationRequired = requireVerification;
if (Boolean(googleClientId) !== Boolean(googleClientSecret)) {
  throw new Error('Configure both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither.');
}
if (requireVerification && (!smtpUrl || !fromAddress)) {
  throw new Error('Email verification is enabled but SCANVIORA_SMTP_URL/SCANVIORA_MAIL_FROM are missing.');
}
const mailer = smtpUrl ? createSmtpTransport(smtpUrl) : null;

export async function verifyEmailDeliveryConnection() {
  if (!mailer) return false;
  try {
    await mailer.verify();
    return true;
  } catch {
    return false;
  }
}

const baseURL = process.env.BETTER_AUTH_URL || 'http://127.0.0.1:5173';
const trustedOrigins = (process.env.SCANVIORA_AUTH_TRUSTED_ORIGINS || 'http://127.0.0.1:5173')
  .split(',').map(s => s.trim()).filter(Boolean);

export const auth = betterAuth({
  // Existing verification table (auth.verification) is reused; no schema migration.
  // Email/password registrations are verified by a six-digit, short-lived code.
  plugins: requireVerification && mailer && fromAddress ? [
    emailOTP({
      otpLength: 6,
      expiresIn: 300,
      allowedAttempts: 3,
      storeOTP: 'hashed',
      disableSignUp: true,
      overrideDefaultEmailVerification: true,
      sendVerificationOnSignUp: false,
      async sendVerificationOTP({ email, otp, type }) {
        // Do not log codes, addresses, or SMTP credentials.
        const subject = type === 'forget-password'
          ? 'Scanviora AI — password reset code'
          : type === 'sign-in' ? 'Scanviora AI — sign-in code' : 'Scanviora AI — verify email';
        await mailer.sendMail({
          from: fromAddress,
          to: email,
          subject,
          text: `Your Scanviora AI verification code: ${otp}\nExpires in 5 minutes. If you did not request it, ignore this email.`,
        });
      },
    }),
  ] : [],
  baseURL,
  basePath: '/api/auth',
  secret,
  trustedOrigins,
  // A dedicated search_path keeps Better Auth away from public and prisma_contract.
  database: new Pool({
    connectionString: process.env.DATABASE_URL,
    options: '-c search_path=auth',
    max: 8,
  }),
  // Google login creates a normal Better Auth server session, just like email.
  ...(googleReady ? { socialProviders: {
    google: {
      clientId: googleClientId!,
      clientSecret: googleClientSecret!,
      prompt: 'select_account' as const,
      mapProfileToUser: (profile: { given_name?: string; family_name?: string; name?: string }) => ({
        firstName: profile.given_name?.trim() || profile.name?.trim().split(/\s+/)[0] || 'Google',
        lastName: profile.family_name?.trim() || profile.name?.trim().split(/\s+/).slice(1).join(' ') || 'User',
      }),
    },
  } } : {}),
  user: {
    additionalFields: {
      firstName: { type: 'string', required: true, input: true },
      lastName: { type: 'string', required: true, input: true },
      phone: { type: 'string', required: false, input: true },
      company: { type: 'string', required: false, input: true },
      role: { type: 'string', required: false, defaultValue: 'user', input: false },
    },
    changeEmail: {
      enabled: true,
      updateEmailWithoutVerification: false,
    },
  },
  emailAndPassword: {
    enabled: true,
    disableSignUp: process.env.SCANVIORA_REGISTRATION_OPEN !== '1',
    minPasswordLength: 7,
    revokeSessionsOnPasswordReset: true,
    maxPasswordLength: 128,
    requireEmailVerification: requireVerification,
    ...(mailer && fromAddress ? {
      sendResetPassword: async ({ user, url }: {user: {email:string}; url:string}) => {
        await mailer.sendMail({from: fromAddress, to: user.email, subject: 'Scanviora AI — Password reset', text: `Reset your password: ${url}`});
      },
    } : {}),
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      // Exact failed-password throttling is enforced in the auth route.
      '/sign-in/email': { window: 60, max: 100 },
      '/sign-up/email': { window: 60, max: 100 },
    },
  },
  emailVerification: {
    sendOnSignUp: false,
    sendOnSignIn: false,
    ...(mailer && fromAddress ? {
      sendVerificationEmail: async ({ user, url }: {user: {email:string}; url:string}) => {
        await mailer.sendMail({from: fromAddress, to: user.email, subject: 'Scanviora AI — Verify your email', text: `Verify your email: ${url}`});
      },
    } : {}),
  },
  session: { expiresIn: 60 * 60 * 24 * 7, updateAge: 60 * 60 * 24 },
  advanced: { useSecureCookies: process.env.NODE_ENV === 'production' },
});

export function authSessionFromNodeHeaders(headers: IncomingHttpHeaders) {
  return auth.api.getSession({
    headers: fromNodeHeaders(headers),
    query: { disableCookieCache: true },
  });
}
