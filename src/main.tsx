import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import "./index.css";
import "./brand/scanviora-brand.css"; // SCANVIORA_BRAND_V1
import App from "./App";
import { ScanFlowProvider } from "./context/ScanFlowContext";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <ScanFlowProvider>
        <App />
      </ScanFlowProvider>
    </BrowserRouter>
  </StrictMode>
);