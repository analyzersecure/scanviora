/**
 * Current WEB -> Android QR session, scoped to one browser tab.
 * No persistent pairing or phone identity is stored.
 * Never place scanned images or cloud/OCR credentials in sessionStorage.
 */
export type MobileScanSession = {
  sessionId: string;
  desktopToken: string;
  pairUrl: string;
  expiresAt: string;
};

const STORAGE_KEY = "docscan.mobile.active-session.v1";

export function readMobileScanSession(): MobileScanSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const candidate: unknown = JSON.parse(raw);
    if (!candidate || typeof candidate !== "object") return null;
    const value = candidate as Record<string, unknown>;
    if (
      typeof value.sessionId !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(value.sessionId) ||
      typeof value.desktopToken !== "string" ||
      value.desktopToken.length < 32 ||
      typeof value.pairUrl !== "string" ||
      typeof value.expiresAt !== "string"
    ) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    const expiresAt = Date.parse(value.expiresAt);
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      window.sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return {
      sessionId: value.sessionId,
      desktopToken: value.desktopToken,
      pairUrl: value.pairUrl,
      expiresAt: value.expiresAt,
    };
  } catch {
    return null;
  }
}

export function storeMobileScanSession(value: MobileScanSession): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Storage can be disabled. Scanning still works while NewDocument is open.
  }
}

/** Clear only the matching session, never a newer one created in another view. */
export function clearMobileScanSession(sessionId?: string): void {
  try {
    const current = readMobileScanSession();
    if (sessionId && current && current.sessionId !== sessionId) return;
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // No storage access; nothing to clean up.
  }
}
