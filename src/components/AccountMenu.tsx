import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ChevronUp,
  LoaderCircle,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { useLanguage } from "../i18n/language";
import "./AccountMenu.css";

type AccountUser = {
  id: string;
  name: string;
  email: string;
  emailVerified?: boolean;
  firstName?: string;
  lastName?: string;
  phone?: string;
};

async function authRequest(path: string, body?: object): Promise<Record<string, unknown>> {
  const response = await fetch(`/api/auth/${path}`, {
    method: body === undefined ? "GET" : "POST",
    credentials: "include",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
    ...(body === undefined ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const data = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) {
    throw new Error(typeof data.message === "string" ? data.message
      : typeof data.error === "string" ? data.error
        : `HTTP ${response.status}`);
  }
  return data;
}

export default function AccountMenu() {
  const { t } = useLanguage();
  const rootRef = useRef<HTMLDivElement>(null);
  const firstInputRef = useRef<HTMLInputElement>(null);
  const focusOnLoadRef = useRef(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [user, setUser] = useState<AccountUser | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const applyUser = useCallback((value: AccountUser | null) => {
    setUser(value);
    setFirstName(value?.firstName || value?.name?.split(/\s+/)[0] || "");
    setLastName(value?.lastName || value?.name?.split(/\s+/).slice(1).join(" ") || "");
    setEmail(value?.email || "");
    setPhone(value?.phone || "");
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await authRequest("get-session");
      const next = data.user && typeof data.user === "object" ? data.user as AccountUser : null;
      applyUser(next);
      if (!next) setError(t("Authentication session unavailable."));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("Could not load account data."));
    } finally {
      setLoading(false);
    }
  }, [applyUser, t]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!open || loading || !user || !focusOnLoadRef.current) return;
    focusOnLoadRef.current = false;
    const frame = requestAnimationFrame(() => firstInputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [loading, open, user]);

  useEffect(() => {
    if (!open) return;
    firstInputRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || busy) return;
      event.preventDefault();
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, busy]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !user) return;
    const nextFirst = firstName.trim();
    const nextLast = lastName.trim();
    const nextEmail = email.trim().toLowerCase();
    const nextPhone = phone.trim();
    if (!nextFirst || !nextLast) {
      setError(t("First name and last name are required."));
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      setError(t("Enter a valid email address."));
      return;
    }
    if (nextPhone && !/^\+?[0-9 ()-]{6,32}$/.test(nextPhone)) {
      setError(t("Enter a valid phone number or leave the field empty."));
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await authRequest("update-user", {
        name: `${nextFirst} ${nextLast}`,
        firstName: nextFirst,
        lastName: nextLast,
        phone: nextPhone,
      });
      let emailNotice = "";
      if (nextEmail !== user.email.toLowerCase()) {
        await authRequest("change-email", {
          newEmail: nextEmail,
          callbackURL: `${window.location.origin}/app`,
        });
        emailNotice = t("Email verification was sent to the new address. The email changes after confirmation.");
      }
      await load();
      setNotice(emailNotice || t("Account details saved."));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("Could not save account details."));
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await authRequest("sign-out", {});
      window.location.assign("/auth?mode=login");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("Sign out failed."));
      setBusy(false);
    }
  }

  const displayName = user ? [user.firstName, user.lastName].filter(Boolean).join(" ") || user.name : t("Account");
  const initials = displayName.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part.charAt(0).toLocaleUpperCase()).join("") || "A";

  return <div className="account-menu-root" ref={rootRef}>
    <button type="button" className={`nav-item account-menu-trigger ${open ? "account-menu-trigger-open" : ""}`} aria-expanded={open} aria-controls="account-profile-menu" onClick={() => {
      if (!open) focusOnLoadRef.current = true;
      setOpen(value => !value);
      setError("");
      setNotice("");
      if (!open) void load();
    }}>
      <div className="nav-icon account-trigger-avatar">{loading ? <LoaderCircle size={17} className="account-spin"/> : initials}</div>
      <div className="nav-copy">
        <strong>{loading ? t("Loading account…") : displayName}</strong>
        <span>{user?.email || t("Account and profile")}</span>
      </div>
      <ChevronUp size={15} className={`account-trigger-chevron ${open ? "is-open" : ""}`} />
    </button>

    {open && <section id="account-profile-menu" className="account-popover" aria-label={t("Account data")}>
      <header className="account-popover-head">
        <span className="account-avatar">{initials}</span>
        <div>
          <span className="account-kicker">{t("SCANVIORA ACCOUNT")}</span>
          <h2>{displayName}</h2>
          <p>{user?.email || t("Signed-in account")}</p>
        </div>
        <button type="button" className="account-close" aria-label={t("Close")} onClick={() => setOpen(false)}><X size={17}/></button>
      </header>

      <div className="account-verified">
        <ShieldCheck size={16}/>
        <span>{user?.emailVerified ? t("Email verified") : t("Email verification pending")}</span>
      </div>

      {loading ? <div className="account-loading"><LoaderCircle size={22} className="account-spin"/><span>{t("Loading account data…")}</span></div> : user ? (
        <form className="account-form" onSubmit={save}>
          <div className="account-form-grid">
            <label><span>{t("First name")} *</span><input ref={firstInputRef} required maxLength={80} autoComplete="given-name" value={firstName} onChange={event => setFirstName(event.target.value)}/></label>
            <label><span>{t("Last name")} *</span><input required maxLength={80} autoComplete="family-name" value={lastName} onChange={event => setLastName(event.target.value)}/></label>
          </div>
          <label><span><Mail size={14}/>{t("Email")} *</span><input required type="email" maxLength={254} autoComplete="email" value={email} onChange={event => setEmail(event.target.value)}/></label>
          <label><span><Phone size={14}/>{t("Phone number")} <small>{t("optional")}</small></span><input type="tel" maxLength={32} autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="+420 700 000 000"/></label>
          {error && <p className="account-message account-message-error" role="alert">{error}</p>}
          {notice && <p className="account-message account-message-ok" role="status"><CheckCircle2 size={15}/>{notice}</p>}
          <div className="account-form-actions">
            <button type="submit" className="account-save" disabled={busy}>
              {busy ? <LoaderCircle size={16} className="account-spin"/> : <CheckCircle2 size={16}/>}
              {busy ? t("Saving…") : t("Save changes")}
            </button>
          </div>
        </form>
      ) : <div className="account-message account-message-error">{error || t("Account data unavailable.")}</div>}

      <footer className="account-popover-footer">
        <button type="button" className="account-signout" disabled={busy} onClick={() => void signOut()}><LogOut size={16}/>{t("Sign out")}</button>
        <span><UserRound size={14}/>{t("Profile data is stored in your secure account.")}</span>
      </footer>
    </section>}
  </div>;
}
