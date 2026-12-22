import { useEffect, useState } from "react";
import { useLanguage } from "../i18n/language";
import {
  Files,
  FileText,
  History,
  Home,
  ScanLine,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import { NavLink, Outlet } from "react-router-dom";
import ContractStudioNavItem from "./ContractStudioNavItem";
import AccountMenu from "./AccountMenu";
import {
  resolveSidebarSystemStatus,
  type ReadinessPayload,
} from "../system/systemStatus";

const navigation: Array<{ name: string; description?: string; path: string; icon: LucideIcon }> = [
  {
    name: "Home",
    description: "Main workspace",
    path: "/app",
    icon: Home,
  },
  {
    name: "New document",
    description: "Scan or upload",
    path: "/new",
    icon: ScanLine,
  },
  {
    name: "Mass document import",
    path: "/batch-import",
    icon: Files,
  },
  {
    name: "People",
    description: "Saved persons",
    path: "/persons",
    icon: Users,
  },
  {
    name: "History",
    description: "Previous documents",
    path: "/history",
    icon: History,
  },
  {
    name: "Contracts",
    description: "Created documents",
    path: "/contracts",
    icon: FileText,
  },
];

export default function AppLayout() {
  const { t } = useLanguage();
  const [readiness, setReadiness] = useState<ReadinessPayload | null>(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function loadReadiness() {
      try {
        const response = await fetch("/health/ready", {
          cache: "no-store",
          credentials: "include",
          signal: controller.signal,
        });
        const body = await response.json().catch(() => null) as ReadinessPayload | null;
        if (active) setReadiness(body);
      } catch {
        if (active) setReadiness(null);
      }
    }
    void loadReadiness();
    const timer = window.setInterval(() => void loadReadiness(), 60_000);
    return () => {
      active = false;
      controller.abort();
      window.clearInterval(timer);
    };
  }, []);
  const systemStatus = resolveSidebarSystemStatus(readiness);
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-symbol">
            <img
              src="/branding/scanviora-64.png"
              alt=""
              width={42}
              height={42}
              decoding="async"
            />
          </div>

          <div className="brand-copy">
            <strong>Scanviora AI</strong>
            <span>{t("Document assistant")}</span>
          </div>
        </div>

        <nav className="navigation">
          {navigation.map((item) => {
            const Icon = item.icon;

            return (
              <NavLink
                key={item.path}
                to={item.path}
                end={item.path === "/app"}
                className={({ isActive }) =>
                  `nav-item ${isActive ? "nav-item-active" : ""}`
                }
              >
                <div className="nav-icon">
                  <Icon size={20} strokeWidth={1.9} />
                </div>

                <div className="nav-copy">
                  <strong>{t(item.name)}</strong>
                  {item.description && <span>{t(item.description)}</span>}
                </div>
              </NavLink>
            );
          })}
          <ContractStudioNavItem />
        </nav>

        <div className="sidebar-footer">
          <div className="system-status">
            <span className={`system-status-dot system-status-dot--${systemStatus.tone}`} />

            <div>
              <strong>{t(systemStatus.title)}</strong>
              <span>{t(systemStatus.detail)}</span>
            </div>
          </div>

          <AccountMenu />

          <NavLink
            to="/settings"
            className={({ isActive }) =>
              `nav-item ${isActive ? "nav-item-active" : ""}`
            }
          >
            <div className="nav-icon">
              <Settings size={19} />
            </div>

            <div className="nav-copy">
              <strong>{t('Settings')}</strong>
              <span>{t('Application preferences')}</span>
            </div>
          </NavLink>
        </div>
      </aside>

      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
}
