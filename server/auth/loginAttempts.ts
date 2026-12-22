export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOGIN_ATTEMPT_WINDOW_SECONDS = 60;

type AttemptEntry = {
  failures: number;
  windowEndsAt: number;
  blockedUntil: number;
};

export class LoginAttemptGuard {
  private readonly entries = new Map<string, AttemptEntry>();

  retryAfter(key: string, now = Date.now()) {
    const entry = this.entries.get(key);
    if (!entry) return 0;
    if (entry.blockedUntil > now) return Math.ceil((entry.blockedUntil - now) / 1000);
    if (entry.windowEndsAt <= now) this.entries.delete(key);
    return 0;
  }

  recordFailure(key: string, now = Date.now()) {
    let entry = this.entries.get(key);
    if (!entry || entry.windowEndsAt <= now) {
      entry = {
        failures: 0,
        windowEndsAt: now + LOGIN_ATTEMPT_WINDOW_SECONDS * 1000,
        blockedUntil: 0,
      };
    }

    entry.failures += 1;
    if (entry.failures >= MAX_FAILED_LOGIN_ATTEMPTS) {
      entry.blockedUntil = now + LOGIN_ATTEMPT_WINDOW_SECONDS * 1000;
    }
    this.entries.set(key, entry);

    return {
      blockedFor: this.retryAfter(key, now),
      remaining: Math.max(0, MAX_FAILED_LOGIN_ATTEMPTS - entry.failures),
    };
  }

  recordSuccess(key: string) {
    this.entries.delete(key);
  }
}

export const loginAttemptGuard = new LoginAttemptGuard();
