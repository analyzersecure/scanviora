export type ReadinessPayload = {
  checks?: {
    database?: string;
    storage?: string;
    ocr?: string;
  };
  capabilities?: {
    ocr?: {
      status?: string;
      reason?: string;
    };
    googleLogin?: {
      status?: string;
    };
    googleDrive?: {
      configured?: boolean;
      access?: string;
      reason?: string;
    };
  };
};

export type SidebarSystemStatus = {
  tone: 'ok' | 'warning' | 'error';
  title: string;
  detail: string;
};

/**
 * Converts the public, coarse readiness contract into UI copy. Google Login,
 * Drive and OCR remain independent and are never inferred from one another.
 */
export function resolveSidebarSystemStatus(
  payload: ReadinessPayload | null,
): SidebarSystemStatus {
  if (!payload?.checks) {
    return {
      tone: 'error',
      title: 'Core services unavailable',
      detail: 'Database or backend health could not be verified',
    };
  }
  if (payload.checks.database !== 'ok') {
    return {
      tone: 'error',
      title: 'Database unavailable',
      detail: 'Document data and account services may be unavailable',
    };
  }
  if (payload.checks.storage !== 'ok') {
    return {
      tone: 'error',
      title: 'Storage unavailable',
      detail: 'Uploaded files cannot be verified',
    };
  }
  if (payload.checks.ocr !== 'ok') {
    return {
      tone: 'warning',
      title: 'OCR configuration incomplete',
      detail: 'Review the Gemini configuration in Settings',
    };
  }
  if (payload.capabilities?.googleLogin?.status !== 'configured') {
    return {
      tone: 'warning',
      title: 'Google Login unavailable',
      detail: 'Email sign-in may still be available',
    };
  }
  if (payload.capabilities?.googleDrive?.configured === false) {
    return {
      tone: 'warning',
      title: 'Google Drive configuration missing',
      detail: 'Google Login is not affected',
    };
  }
  if (payload.capabilities?.googleDrive?.access !== 'approved') {
    return {
      tone: 'warning',
      title: 'Google Drive approval pending',
      detail: 'Google Login remains available',
    };
  }
  return {
    tone: 'ok',
    title: 'Everything is ready',
    detail: 'Core services and integrations are available',
  };
}
