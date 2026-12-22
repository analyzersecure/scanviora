import nodemailer from 'nodemailer';

export type SmtpTransportSettings = {
  host: string;
  port: number;
  secure: boolean;
  auth?: {
    user: string;
    pass: string;
  };
};

function safeDecode(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Mail provider URLs are often pasted with an unescaped `@` in the username
 * and spaces in an app password. Parse the final authority separator so those
 * otherwise valid credentials still reach nodemailer.
 */
export function parseSmtpTransportUrl(rawUrl: string): SmtpTransportSettings {
  const match = rawUrl.trim().match(/^([a-z][a-z0-9+.-]*):\/\/(.+)$/i);
  if (!match) throw new Error('SCANVIORA_SMTP_URL must be an smtp:// or smtps:// URL.');

  const scheme = match[1].toLowerCase();
  if (scheme !== 'smtp' && scheme !== 'smtps') {
    throw new Error('SCANVIORA_SMTP_URL must use the smtp:// or smtps:// scheme.');
  }

  const authority = match[2];
  const hostSeparator = authority.lastIndexOf('@');
  if (hostSeparator < 1) throw new Error('SCANVIORA_SMTP_URL is missing SMTP credentials.');

  const credentials = authority.slice(0, hostSeparator);
  const endpoint = authority.slice(hostSeparator + 1);
  const endpointMatch = endpoint.match(/^([^/:]+)(?::(\d+))?\/?$/);
  if (!endpointMatch) throw new Error('SCANVIORA_SMTP_URL has an invalid SMTP host or port.');

  const credentialSeparator = credentials.indexOf(':');
  if (credentialSeparator < 1) throw new Error('SCANVIORA_SMTP_URL is missing the SMTP password.');

  const host = endpointMatch[1];
  const port = Number(endpointMatch[2] || (scheme === 'smtps' ? 465 : 587));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SCANVIORA_SMTP_URL has an invalid SMTP port.');
  }

  return {
    host,
    port,
    secure: scheme === 'smtps' || port === 465,
    auth: {
      user: safeDecode(credentials.slice(0, credentialSeparator)),
      pass: safeDecode(credentials.slice(credentialSeparator + 1)),
    },
  };
}

export function createSmtpTransport(smtpUrl: string) {
  return nodemailer.createTransport({
    ...parseSmtpTransportUrl(smtpUrl),
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
}
