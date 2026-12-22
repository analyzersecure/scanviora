import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { RefreshCw, ScanLine, ShieldCheck } from 'lucide-react';
import './WorkspaceGate.css';

type Workspace = { id: string; name: string; role: string; createdAt: string };
type AuthStatus = { enabled: boolean; authenticated: boolean };
type GateState = 'loading' | 'unauthenticated' | 'ready' | 'error';

/**
 * Protects the ORIGINAL Scanviora UI. This is NOT a new scanner or workspace UI.
 * The existing server-side HTTP 423 gate remains in force for unisolated legacy APIs.
 */
export default function WorkspaceGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>('loading');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const location = useLocation();

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    async function check() {
      setState('loading');
      const authResponse = await fetch('/api/auth-status', {
        credentials: 'include', cache: 'no-store', signal: controller.signal,
      });
      if (!authResponse.ok) throw new Error('Не удалось связаться с сервером авторизации.');
      const status = await authResponse.json() as AuthStatus;
      if (!status.enabled || !status.authenticated) {
        if (active) setState('unauthenticated');
        return;
      }
      // Workspace ID is NEVER taken from the URL, query params or browser storage.
      const response = await fetch('/api/workspace/me', {
        credentials: 'include', cache: 'no-store', signal: controller.signal,
      });
      if (response.status === 401) { if (active) setState('unauthenticated'); return; }
      if (!response.ok) throw new Error('Не удалось проверить персональное пространство.');
      const data = await response.json() as { workspace?: Workspace | null };
      let workspace = data.workspace;
      if (!workspace) {
        const bootstrap = await fetch('/api/workspace/bootstrap', {
          method: 'POST', credentials: 'include', cache: 'no-store', signal: controller.signal,
          headers: { 'Content-Type': 'application/json' }, body: '{}',
        });
        if (bootstrap.status === 401) { if (active) setState('unauthenticated'); return; }
        if (!bootstrap.ok) throw new Error('Не удалось подготовить аккаунт.');
        workspace = (await bootstrap.json() as {workspace: Workspace}).workspace;
      }
      if (!workspace?.id) throw new Error('Ошибка привязки аккаунта к пространству.');
      if (active) setState('ready');
    }
    void check().catch((reason: unknown) => {
      if (active && !controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : 'Ошибка подключения.');
        setState('error');
      }
    });
    return () => { active = false; controller.abort(); };
  }, [retry]);

  if (state === 'ready') return <>{children}</>;
  if (state === 'unauthenticated') return <Navigate to="/auth?mode=login" state={{ from: location.pathname }} replace />;
  return <main className="workspace-stage">
    <div className="workspace-stage-header"><Link to="/" className="workspace-stage-back">Главная страница</Link><div className="workspace-stage-logo"><ScanLine size={20}/> Scanviora AI</div></div>
    <section className="workspace-stage-card">
      <div className="workspace-stage-icon"><ShieldCheck size={28}/></div>
      <h1>{state === 'loading' ? 'Открываем Scanviora AI' : 'Не удалось открыть Scanviora AI'}</h1>
      <p>{state === 'loading' ? 'Проверяем вашу сессию…' : error}</p>
      {state === 'error' && <button className="workspace-stage-button" type="button" onClick={() => setRetry(v => v + 1)}><RefreshCw size={16}/> Повторить</button>}
    </section>
  </main>;
}
