import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Mail, ScanLine, ArrowLeft, LogOut, Eye, EyeOff } from 'lucide-react';
import './AuthPage.css';
import ScanvioraStarfield from '../components/ScanvioraStarfield';
import { useLanguage, type UiLanguage } from '../i18n/language';
import { authCopy, formatAuthCopy, type AuthCopy } from '../i18n/authCopy';

type CurrentUser = { id: string; email: string; name: string; emailVerified?: boolean; firstName?: string; lastName?: string; phone?: string; company?: string };
type Mode = 'login' | 'register' | 'verify' | 'forgot' | 'reset' | 'reset-otp';
const api = '/api/auth';
const passwordMinLength = 7;

class AuthApiError extends Error {
  status: number;
  retryAfterSeconds: number;

  constructor(message: string, status: number, retryAfterSeconds: number) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function localizeAuthError(message: string, copy: AuthCopy) {
  if (/invalid email or password|invalid credentials/i.test(message)) return copy.invalidCredentials;
  if (/user already exists|already exists/i.test(message)) return copy.accountExists;
  if (/email not verified|email is not verified|unverified/i.test(message)) return copy.emailNotConfirmed;
  if (/invalid email/i.test(message)) return copy.invalidEmail;
  return message;
}

export default function AuthPage() {
  const { language, setLanguage } = useLanguage();
  const returnTo = (() => {
    const requested = new URLSearchParams(window.location.search).get('returnTo') || '/app';
    return requested.startsWith('/') && !requested.startsWith('//') && requested.length <= 512
      ? requested
      : '/app';
  })();
  const copy = authCopy[language];
  const [params] = useSearchParams();
  const requestedMode = params.get('mode');
  const resetToken = params.get('token') || '';
  const [mode, setMode] = useState<Mode>(requestedMode === 'register' ? 'register' : requestedMode === 'verify' ? 'verify' : requestedMode === 'forgot' ? 'forgot' : requestedMode === 'reset' ? 'reset' : 'login');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [capabilities, setCapabilities] = useState<{ googleEnabled: boolean; emailDeliveryEnabled: boolean; emailVerificationRequired: boolean } | null>(null);
  const [error, setError] = useState(params.get('error') ? copy.googleFailed : '');
  const [message, setMessage] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(6).fill(''));
  const [showPassword, setShowPassword] = useState(false);
  const [retryAfterSeconds, setRetryAfterSeconds] = useState(0);
  const googleReturnPending = useRef(false);
  const retryDeadline = useRef(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const otp = otpDigits.join('');
  const passwordTooShort = password.length > 0 && password.length < passwordMinLength;
  useEffect(() => {
    if (window.location.hostname !== '127.0.0.1') return;
    const canonical = new URL(window.location.href);
    canonical.hostname = 'localhost';
    window.location.replace(canonical.toString());
  }, []);
  useEffect(() => {
    if (retryAfterSeconds <= 0) return;
    const updateCountdown = () => {
      setRetryAfterSeconds(Math.max(0, Math.ceil((retryDeadline.current - Date.now()) / 1000)));
    };
    const timer = window.setInterval(updateCountdown, 1000);
    updateCountdown();
    return () => window.clearInterval(timer);
  }, [retryAfterSeconds]);
  useEffect(() => {
    // Browser back / canceled Google OAuth: release the preserved form state.
    const unlockAfterGoogleReturn = () => {
      if (!googleReturnPending.current) return;
      googleReturnPending.current = false;
      setBusy(false);
      setError(copy.googleCancelled);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') unlockAfterGoogleReturn();
    };
    window.addEventListener('pageshow', unlockAfterGoogleReturn);
    window.addEventListener('focus', unlockAfterGoogleReturn);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('pageshow', unlockAfterGoogleReturn);
      window.removeEventListener('focus', unlockAfterGoogleReturn);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [copy.googleCancelled]);


  async function refresh() {
    const response = await fetch(`${api}/get-session`, { credentials: 'include', cache: 'no-store' });
    if (!response.ok) { setUser(null); return null; }
    const data = await response.json() as { user?: CurrentUser };
    const resolved = data?.user ?? null;
    setUser(resolved && (!capabilities?.emailVerificationRequired || resolved.emailVerified === true) ? resolved : null);
    return resolved;
  }
  useEffect(() => {
    let active = true;
    void (async () => {
      const r = await fetch('/api/auth-status', { credentials: 'include', cache: 'no-store' });
      if (!r.ok) throw new Error('Server unavailable');
      const status = await r.json() as { googleEnabled?: boolean; emailDeliveryEnabled?: boolean; emailVerificationRequired?: boolean };
      if (!active) return;
      const next = { googleEnabled: status.googleEnabled === true, emailDeliveryEnabled: status.emailDeliveryEnabled === true, emailVerificationRequired: status.emailVerificationRequired === true };
      setCapabilities(next);
      const response = await fetch(`${api}/get-session`, { credentials: 'include', cache: 'no-store' });
      const session = response.ok ? await response.json() as {user?: CurrentUser} : null;
      if (!active) return;
      const currentUser = session?.user ?? null;
      if (currentUser && next.emailVerificationRequired && currentUser.emailVerified !== true) {
        setUser(null); setEmail(currentUser.email); setMode('verify');
      } else {
        setUser(currentUser);
      }
    })().catch(() => { if (active) setError(copy.serverUnavailable); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [copy.serverUnavailable]);

  function changeMode(next: Mode) {
    setMode(next); setError(''); setMessage(''); setPassword(''); setOtpDigits(Array(6).fill('')); setShowPassword(false); setRetryAfterSeconds(0); retryDeadline.current = 0;
  }

  async function apiPost(path: string, body: object) {
    const response = await fetch(`${api}/${path}`, {
      method: 'POST', credentials: 'include', cache: 'no-store',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json().catch(() => ({})) as { message?: string; error?: string; url?: string; redirect?: boolean };
    if (!response.ok) {
      const retryAfter = Number(response.headers.get('x-retry-after') || response.headers.get('retry-after') || 60);
      throw new AuthApiError(
        localizeAuthError(result.message || result.error || `HTTP ${response.status}`, copy),
        response.status,
        Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : 60,
      );
    }
    return result;
  }

  async function sendEmailCode(verificationEmail: string) {
    if (!capabilities?.emailDeliveryEnabled) {
      throw new Error(copy.emailNotConfigured);
    }
    await apiPost('email-otp/send-verification-otp', { email: verificationEmail.trim().toLowerCase(), type: 'email-verification' });
  }

  function presentRequestError(err: unknown, fallback: string) {
    if (err instanceof AuthApiError && err.status === 429) {
      setError('');
      retryDeadline.current = Date.now() + err.retryAfterSeconds * 1000;
      setRetryAfterSeconds(err.retryAfterSeconds);
      return;
    }
    setError(err instanceof Error ? err.message : fallback);
  }

  async function resendCode() {
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await sendEmailCode(email);
      setMessage(copy.newCodeSent);
    } catch (err) { presentRequestError(err, copy.codeSendFailed); }
    finally { setBusy(false); }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      if (mode === 'verify') {
        if (!/^\d{6}$/.test(otp)) throw new Error(copy.invalidOtp);
        await apiPost('email-otp/verify-email', { email: email.trim().toLowerCase(), otp });
        setOtpDigits(Array(6).fill('')); changeMode('login');
        setMessage(copy.emailVerified);
      } else if (mode === 'forgot') {
        if (!capabilities?.emailDeliveryEnabled) throw new Error(copy.forgotNeedsSmtp);
        await apiPost('email-otp/request-password-reset', { email: email.trim().toLowerCase() });
        setMode('reset-otp');
        setMessage(copy.forgotCodeSent);
      } else if (mode === 'reset-otp') {
        if (!/^\d{6}$/.test(otp)) throw new Error(copy.invalidOtp);
        if (password.length < passwordMinLength) throw new Error(formatAuthCopy(copy.passwordTooShort, { min: passwordMinLength }));
        await apiPost('email-otp/reset-password', { email: email.trim().toLowerCase(), otp, password });
        changeMode('login');
        setMessage(copy.passwordChanged);
      } else if (mode === 'reset') {
        if (!resetToken) throw new Error(copy.resetLinkInvalid);
        if (password.length < passwordMinLength) throw new Error(formatAuthCopy(copy.passwordTooShort, { min: passwordMinLength }));
        await apiPost('reset-password', { newPassword: password, token: resetToken });
        changeMode('login');
        setMessage(copy.passwordUpdated);
      } else {
        if (password.length < passwordMinLength) throw new Error(formatAuthCopy(copy.passwordTooShort, { min: passwordMinLength }));
        if (mode === 'register' && (!firstName.trim() || !lastName.trim())) throw new Error(copy.namesRequired);
        if (mode === 'register' && capabilities?.emailVerificationRequired && !capabilities.emailDeliveryEnabled) {
          throw new Error(copy.registrationUnavailable);
        }
        const address = email.trim().toLowerCase();
        const body = mode === 'register' ? {
          name: `${firstName.trim()} ${lastName.trim()}`,
          firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim() || undefined, company: company.trim() || undefined,
          email: address, password,
        } : { email: address, password };
        try {
          await apiPost(mode === 'register' ? 'sign-up/email' : 'sign-in/email', body);
        } catch (err) {
          const description = err instanceof Error ? err.message : '';
          if (mode === 'login' && capabilities?.emailVerificationRequired && /verif|unverified|не подтверж/i.test(description)) {
            setPassword(''); setMode('verify');
            await sendEmailCode(address);
            setMessage(copy.unverifiedLoginCodeSent);
            return;
          }
          if (mode === 'register' && /уже существует|already exists/i.test(description)) {
            setPassword(''); setMode('login');
            setMessage(copy.existingAccountLogin);
            return;
          }
          throw err;
        }
        setPassword('');
        if (mode === 'register' && capabilities?.emailVerificationRequired) {
          setMode('verify');
          await sendEmailCode(address);
          setMessage(copy.checkEmailCode);
          return;
        }
        const sessionUser = await refresh();
        if (sessionUser && (!capabilities?.emailVerificationRequired || sessionUser.emailVerified === true)) {
          window.location.assign(returnTo);
        } else if (capabilities?.emailVerificationRequired) {
          setMode('verify'); await sendEmailCode(address);
          setMessage(copy.confirmEmailCode);
        } else {
          setMessage(copy.accountCreated);
        }
      }
    } catch (err) {
      presentRequestError(err, copy.authError);
    } finally { setBusy(false); }
  }

  async function googleSignIn() {
    if (busy) return;
    if (!capabilities?.googleEnabled) { setError(copy.googleNotConfigured); return; }
    googleReturnPending.current = true;
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await apiPost('sign-in/social', {
        provider: 'google', callbackURL: `${window.location.origin}${returnTo}`,
        errorCallbackURL: `${window.location.origin}/auth?error=google&returnTo=${encodeURIComponent(returnTo)}`,
      });
      if (!result.url) throw new Error(copy.googleNotConfigured);
      const redirect = new URL(result.url);
      if (redirect.protocol !== 'https:' || !(redirect.hostname === 'accounts.google.com' || redirect.hostname.endsWith('.google.com'))) {
        throw new Error(copy.googleUnexpectedRedirect);
      }
      if (!googleReturnPending.current) return;
      window.location.assign(redirect.href);
    } catch (err) {
      googleReturnPending.current = false;
      presentRequestError(err, copy.googleError);
      setBusy(false);
    }
  }

  async function signOut() {
    setBusy(true); setError('');
    try {
      await apiPost('sign-out', {});
      await refresh();
      setMessage(copy.signOutSuccess);
    } catch (err) { presentRequestError(err, copy.signOutError); }
    finally { setBusy(false); }
  }

  function updateOtpAt(index: number, rawValue: string) {
    const digits = rawValue.replace(/\D/g, '');
    const next = [...otpDigits];
    if (!digits) {
      next[index] = '';
      setOtpDigits(next);
      return;
    }
    for (let offset = 0; offset < digits.length && index + offset < 6; offset += 1) {
      next[index + offset] = digits[offset];
    }
    setOtpDigits(next);
    otpRefs.current[Math.min(5, index + digits.length)]?.focus();
  }

  function handleOtpKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !otpDigits[index] && index > 0) {
      event.preventDefault();
      otpRefs.current[index - 1]?.focus();
      return;
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      otpRefs.current[index - 1]?.focus();
    }
    if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault();
      otpRefs.current[index + 1]?.focus();
    }
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    const digits = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!digits) return;
    event.preventDefault();
    setOtpDigits(digits.padEnd(6, ' ').split('').map(value => value.trim()));
    otpRefs.current[Math.min(5, digits.length - 1)]?.focus();
  }

  const heading = user ? copy.signedInTitle
    : mode === 'register' ? copy.registerTitle
      : mode === 'verify' ? copy.verifyTitle
        : mode === 'forgot' ? copy.forgotTitle
          : mode === 'reset-otp' ? copy.resetOtpTitle
            : mode === 'reset' ? copy.resetTitle
              : copy.loginTitle;
  const subtitle = user ? copy.signedInSubtitle
    : mode === 'verify' ? copy.verifySubtitle
      : mode === 'forgot' ? copy.forgotSubtitle
        : mode === 'reset-otp' ? copy.resetOtpSubtitle
          : mode === 'reset' ? copy.resetSubtitle
            : mode === 'register' ? copy.registerSubtitle
              : copy.loginSubtitle;
  const submitLabel = busy ? copy.submitting
    : mode === 'register' ? copy.registerAction
      : mode === 'forgot' ? copy.sendCodeAction
        : mode === 'verify' ? copy.verifyAction
          : mode === 'reset-otp' ? copy.resetOtpAction
            : mode === 'reset' ? copy.resetAction
              : copy.loginAction;

  return <main className="scan-auth-page">
    <ScanvioraStarfield/>
    <div className="scan-auth-orb scan-auth-orb-left"/><div className="scan-auth-orb scan-auth-orb-right"/>
    <div className="scan-auth-frame">
      <div className="scan-auth-topbar">
        <Link to="/" className="scan-auth-back"><ArrowLeft size={17}/> {copy.backHome}</Link>
        <div className="scan-auth-language" role="group" aria-label={copy.language}>
          {(['ru', 'en', 'cs'] as UiLanguage[]).map(code => <button key={code} type="button" aria-pressed={language === code} onClick={() => { setError(''); setMessage(''); setLanguage(code); }}>{code.toUpperCase()}</button>)}
        </div>
      </div>
      <div className="scan-auth-brand"><span className="scan-auth-mark"><ScanLine size={25}/></span><span><strong>Scanviora AI</strong><small>DOCUMENT INTELLIGENCE</small></span></div>
      <div className="scan-auth-panel">
        <h1>{heading}</h1>
        <p className="scan-auth-subtitle">{subtitle}</p>
        {error && <div role="alert" className="scan-auth-alert">{error}</div>}
        {message && <div role="status" className="scan-auth-notice">{message}</div>}
        {loading ? <p>{copy.loadingSession}</p> : user ? <div className="scan-auth-session">
          <strong>{user.name}</strong><span><Mail size={15}/> {user.email}</span>
          <Link className="scan-auth-submit" to="/app" style={{ textDecoration: 'none', justifyContent: 'center', marginTop: 16 }}>{copy.openApp} →</Link>
          <button className="scan-auth-submit" disabled={busy} onClick={() => void signOut()}><LogOut size={17}/> {copy.signOut}</button>
        </div> : <>
          {(mode === 'login' || mode === 'register') && <div className="scan-auth-tabs"><button type="button" className={mode === 'login' ? 'active' : ''} onClick={() => changeMode('login')}>{copy.loginTab}</button><button type="button" className={mode === 'register' ? 'active' : ''} onClick={() => changeMode('register')}>{copy.registerTab}</button></div>}
          <form onSubmit={submit} className="scan-auth-form">
            {mode === 'register' && <div className="scan-auth-split"><label>{copy.firstName}<input required maxLength={80} autoComplete="given-name" value={firstName} onChange={e => setFirstName(e.target.value)}/></label><label>{copy.lastName}<input required maxLength={80} autoComplete="family-name" value={lastName} onChange={e => setLastName(e.target.value)}/></label></div>}
            {mode === 'register' && <label>{copy.phone} <span className="scan-auth-optional">({copy.optional})</span><input type="tel" maxLength={32} autoComplete="tel" value={phone} onChange={e => setPhone(e.target.value)} placeholder="+420 700 000 000"/></label>}
            {mode === 'register' && <label>{copy.company} <span className="scan-auth-optional">({copy.optional})</span><input maxLength={150} autoComplete="organization" value={company} onChange={e => setCompany(e.target.value)}/></label>}
            {mode !== 'reset' && <label>{copy.email}<input required type="email" autoComplete="email" readOnly={mode === 'verify'} value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"/></label>}
            {mode !== 'forgot' && mode !== 'verify' && <label>{mode === 'reset' || mode === 'reset-otp' ? copy.newPassword : copy.password}<span className="scan-auth-password-control"><input required type={showPassword ? 'text' : 'password'} minLength={passwordMinLength} maxLength={128} aria-invalid={passwordTooShort} aria-describedby={passwordTooShort ? 'scan-auth-password-warning' : undefined} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} placeholder={formatAuthCopy(copy.passwordPlaceholder, { min: passwordMinLength })}/><button type="button" className="scan-auth-password-toggle" aria-label={showPassword ? copy.hidePassword : copy.showPassword} title={showPassword ? copy.hidePassword : copy.showPassword} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></span>{passwordTooShort && <span id="scan-auth-password-warning" className="scan-auth-field-warning">{formatAuthCopy(copy.passwordWarning, { min: passwordMinLength })}</span>}</label>}
            {(mode === 'verify' || mode === 'reset-otp') && <div className="scan-auth-otp-block">
              <span className="scan-auth-otp-title">{copy.otpLabel}</span>
              <div className="scan-auth-email-target"><Mail size={16}/><span>{copy.codeSentTo} <strong>{email}</strong></span></div>
              <div className="scan-auth-otp" role="group" aria-label={copy.otpLabel}>
                {otpDigits.map((digit, index) => <input
                  key={index}
                  ref={element => { otpRefs.current[index] = element; }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]"
                  maxLength={1}
                  autoComplete={index === 0 ? 'one-time-code' : 'off'}
                  aria-label={formatAuthCopy(copy.otpDigitLabel, { number: index + 1 })}
                  value={digit}
                  onChange={event => updateOtpAt(index, event.target.value)}
                  onKeyDown={event => handleOtpKeyDown(index, event)}
                  onPaste={handleOtpPaste}
                  onFocus={event => event.currentTarget.select()}
                />)}
              </div>
              <span className="scan-auth-otp-hint">{copy.verifySubtitle}</span>
            </div>}
            <button className="scan-auth-submit" type="submit" disabled={busy || retryAfterSeconds > 0}>{retryAfterSeconds > 0 ? `${retryAfterSeconds} s` : submitLabel} <span>→</span></button>
            {retryAfterSeconds > 0 && <p className="scan-auth-inline-status" role="status">{formatAuthCopy(copy.rateLimited, { seconds: retryAfterSeconds })}</p>}
          </form>
          {(mode === 'login' || mode === 'register') && <>
            <div className="scan-auth-divider"><span>{copy.or}</span></div>
            <div className="scan-auth-social"><button type="button" disabled={busy || !capabilities?.googleEnabled} title={capabilities?.googleEnabled ? undefined : copy.googleNotConfigured} onClick={() => void googleSignIn()}><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M21.35 12.2c0-.68-.06-1.32-.18-1.95H12v3.7h5.24a4.5 4.5 0 0 1-1.97 2.94v2.42h3.18c1.86-1.72 2.9-4.25 2.9-7.11Z"/><path fill="#34A853" d="M12 21.5c2.67 0 4.92-.88 6.56-2.39l-3.18-2.42c-.89.59-2.03.94-3.38.94-2.6 0-4.8-1.75-5.59-4.1H3.13v2.5A9.5 9.5 0 0 0 12 21.5Z"/><path fill="#FBBC05" d="M6.41 13.53A5.9 5.9 0 0 1 6.1 12c0-.53.11-1.04.31-1.53v-2.5H3.13A9.45 9.45 0 0 0 2.12 12c0 1.53.36 2.98 1.01 4.03l3.28-2.5Z"/><path fill="#EA4335" d="M12 6.37c1.45 0 2.75.5 3.77 1.48l2.82-2.83A9.14 9.14 0 0 0 12 2.5a9.5 9.5 0 0 0-8.87 5.47l3.28 2.5c.79-2.35 2.99-4.1 5.59-4.1Z"/></svg> {copy.googleContinue}</button></div>
          </>}
          {mode === 'login' && <button type="button" className="scan-auth-text-link" onClick={() => changeMode('forgot')}>{copy.forgotPassword}</button>}
          {mode === 'verify' && <button type="button" disabled={busy} className="scan-auth-text-link" onClick={() => void resendCode()}>{copy.resendCode}</button>}
          {(mode === 'forgot' || mode === 'reset' || mode === 'reset-otp' || mode === 'verify') && <button type="button" className="scan-auth-text-link" onClick={() => changeMode('login')}>{copy.backToLogin}</button>}
        </>}
      </div>
    </div>
  </main>;
}
