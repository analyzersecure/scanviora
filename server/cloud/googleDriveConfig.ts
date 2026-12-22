export type GoogleDriveOAuthConfig = {
  configured: boolean;
  clientId: string;
  clientSecret: string;
  encryptionKeyHex: string;
  frontendUrl: string;
  redirectUri: string;
  configurationCode: string | null;
};

type Environment = Record<string, string | undefined>;

function parseHttpUrl(value: string): URL | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

export function resolveGoogleDriveOAuthConfig(env: Environment): GoogleDriveOAuthConfig {
  const clientId = env.GOOGLE_DRIVE_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim() ?? "";
  const encryptionKeyHex = env.GOOGLE_DRIVE_ENCRYPTION_KEY?.trim() ?? "";
  const frontendUrl = (env.GOOGLE_DRIVE_FRONTEND_URL?.trim() || "http://localhost:5173").replace(/\/$/, "");
  const redirectUri = env.GOOGLE_DRIVE_REDIRECT_URI?.trim()
    || `${frontendUrl}/api/cloud/drive/oauth/callback`;

  const base = {
    clientId,
    clientSecret,
    encryptionKeyHex,
    frontendUrl,
    redirectUri,
  };

  if (!clientId || !clientSecret) {
    return { ...base, configured: false, configurationCode: "OAUTH_CLIENT_MISSING" };
  }
  if (!/^[a-f\d]{64}$/i.test(encryptionKeyHex)) {
    return { ...base, configured: false, configurationCode: "ENCRYPTION_KEY_INVALID" };
  }

  const frontend = parseHttpUrl(frontendUrl);
  const redirect = parseHttpUrl(redirectUri);
  if (!frontend || frontend.pathname !== "/" || frontend.search || frontend.hash || frontend.username || frontend.password) {
    return { ...base, configured: false, configurationCode: "FRONTEND_URL_INVALID" };
  }
  if (!redirect || redirect.search || redirect.hash || redirect.username || redirect.password) {
    return { ...base, configured: false, configurationCode: "REDIRECT_URI_INVALID" };
  }
  if (redirect.origin !== frontend.origin) {
    return { ...base, configured: false, configurationCode: "REDIRECT_ORIGIN_MISMATCH" };
  }
  if (redirect.pathname !== "/api/cloud/drive/oauth/callback") {
    return { ...base, configured: false, configurationCode: "REDIRECT_PATH_INVALID" };
  }

  return {
    ...base,
    frontendUrl: frontend.origin,
    redirectUri: redirect.href,
    configured: true,
    configurationCode: null,
  };
}
