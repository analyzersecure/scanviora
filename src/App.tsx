import { lazy, Suspense } from "react";
import { ThemeProvider } from "./theme/theme";
import "./theme/dark.css";
import UI2Polish from "./theme/UI2Polish";
import { LanguageProvider } from "./i18n/language";
import { Navigate, Route, Routes } from "react-router-dom";
import WorkspaceGate from "./pages/WorkspaceGate";

import "./pages/ContractStudioLinks.css";

const PublicLanding = lazy(() => import("./pages/PublicLanding"));
const AuthPage = lazy(() => import("./pages/AuthPage"));
const AppLayout = lazy(() => import("./components/AppLayout"));
const ContractTemplateStudio = lazy(() => import("./pages/ContractTemplateStudio"));
const PersonDetails = lazy(() => import("./pages/PersonDetails"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const CloudStorage = lazy(() => import("./pages/CloudStorage"));
const NewDocument = lazy(() => import("./pages/NewDocument"));
const BatchImport = lazy(() => import("./pages/BatchImport"));
const Review = lazy(() => import("./pages/Review"));
const PersonResult = lazy(() => import("./pages/PersonResult"));
const History = lazy(() => import("./pages/History"));
const Contracts = lazy(() => import("./pages/Contracts"));
const Counterparties = lazy(() => import("./pages/Counterparties"));
const ContractPreview = lazy(() => import("./pages/ContractPreview"));
const EditSavedDocument = lazy(() => import("./pages/EditSavedDocument"));
const Settings = lazy(() => import("./pages/Settings"));

// Keep background handoff polling and workspace motion out of the public landing.
function WorkspaceShell() {
  return (
    <WorkspaceGate>
      <UI2Polish />

      <AppLayout />
    </WorkspaceGate>
  );
}

export default function App() {
  return (
    <ThemeProvider>
    <LanguageProvider>
      <Suspense fallback={<main className="workspace-stage" aria-busy="true"><section className="workspace-stage-card"><p>Loading Scanviora AI…</p></section></main>}>
        <Routes>
          <Route path="/" element={<PublicLanding />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/*" element={<WorkspaceShell />}>
            <Route path="local-ai" element={<Navigate to="/app" replace />} />
            <Route path="contract-templates" element={<ContractTemplateStudio />} />
            <Route path="hpp-contracts" element={<Navigate to="/contract-templates?contractType=HPP" replace />} />
            <Route path="app" element={<Dashboard />} />
            <Route path="cloud-storage" element={<CloudStorage />} />
            <Route path="new" element={<NewDocument />} />
            <Route path="batch-import" element={<BatchImport />} />
            <Route path="review" element={<Review />} />
            <Route path="person-result" element={<PersonResult />} />
            <Route path="history" element={<History />} />
            <Route path="persons/:personId" element={<PersonDetails />} />
            <Route path="counterparties" element={<Counterparties />} />
            <Route path="persons" element={<Counterparties />} />
            <Route path="contracts" element={<Contracts />} />
            <Route path="contract-preview" element={<ContractPreview />} />
            <Route path="contracts/:contractId/edit-person" element={<EditSavedDocument />} />
            <Route path="persons/:personId/scans/:scanId/edit-source" element={<EditSavedDocument />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Routes>
      </Suspense>
    </LanguageProvider>
    </ThemeProvider>
  );
}
