import { useLanguage } from "../i18n/language";
import {
  useEffect,
  useRef,
  useState,
} from "react";

import { useNavigate } from "react-router-dom";

type WorkplaceHandoff = {
  id: string;
  personId: string;
  personDocumentId: string;
  scanId: string;
  createdAt: string;
};

type WorkplaceHandoffResponse = {
  success: boolean;
  handoff: WorkplaceHandoff | null;
};

const API_BASE_URL = "";

export default function MobileHandoffListener() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const processingRef = useRef(false);
  const [loadingHandoff, setLoadingHandoff] =
    useState<WorkplaceHandoff | null>(null);

  useEffect(() => {
    let stopped = false;

    async function pollHandoff() {
      if (stopped || processingRef.current) {
        return;
      }

      try {
        const response = await fetch(
          `${API_BASE_URL}/api/workplace-handoff`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        if (!response.ok) {
          return;
        }

        const data =
          (await response.json()) as WorkplaceHandoffResponse;

        const handoff = data.handoff;

        if (
          !data.success ||
          !handoff ||
          !handoff.id ||
          !handoff.personId ||
          !handoff.scanId
        ) {
          return;
        }

        const handledId =
          sessionStorage.getItem(
            "docscan:lastHandledHandoff"
          );

        if (handledId === handoff.id) {
          return;
        }

        processingRef.current = true;

        sessionStorage.setItem(
          "docscan:lastHandledHandoff",
          handoff.id
        );

        setLoadingHandoff(handoff);

        try {
          await fetch(
            `${API_BASE_URL}/api/person/${encodeURIComponent(
              handoff.personId
            )}`,
            {
              method: "GET",
              cache: "no-store",
            }
          );
        } catch {
          // Navigation can still proceed.
        }

        await new Promise<void>((resolve) =>
          window.setTimeout(resolve, 1200)
        );

        if (stopped) {
          return;
        }

        navigate(
          `/persons/${encodeURIComponent(
            handoff.personId
          )}?scanId=${encodeURIComponent(
            handoff.scanId
          )}&source=mobile`,
          {
            replace: true,
          }
        );

        try {
          await fetch(
            `${API_BASE_URL}/api/workplace-handoff`,
            {
              method: "DELETE",
            }
          );
        } catch (error) {
          console.error(
            "[Scanviora AI] Failed to clear handoff:",
            error
          );
        }

        setLoadingHandoff(null);
      } catch (error) {
        console.debug(
          "[Scanviora AI] Handoff poll unavailable:",
          error
        );
      } finally {
        processingRef.current = false;
      }
    }

    pollHandoff();

    const timer =
      window.setInterval(
        pollHandoff,
        1000
      );

    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [navigate]);

  if (!loadingHandoff) {
    return null;
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000000,
        background: "rgba(15, 23, 42, 0.32)",
        backdropFilter: "blur(7px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <div
        style={{
          width: "min(420px, 100%)",
          padding: "34px 32px",
          borderRadius: 26,
          background: "#ffffff",
          boxShadow:
            "0 30px 100px rgba(15, 23, 42, 0.24)",
          textAlign: "center",
        }}
      >
        <div
          style={{
            width: 64,
            height: 64,
            margin: "0 auto 22px",
            borderRadius: 20,
            background:
              "linear-gradient(135deg, #eef2ff, #e0e7ff)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <div
            style={{
              width: 30,
              height: 30,
              borderRadius: "50%",
              border:
                "4px solid rgba(91, 111, 245, 0.18)",
              borderTopColor: "#5b6ff5",
              animation:
                "docscan-mobile-spin 0.72s linear infinite",
            }}
          />
        </div>

        <div
          style={{
            fontSize: 12,
            fontWeight: 800,
            letterSpacing: "0.12em",
            color: "#5b6ff5",
            textTransform: "uppercase",
          }}
        >
          Scanviora AI
        </div>

        <div
          style={{
            marginTop: 8,
            fontSize: 24,
            fontWeight: 800,
            color: "#111827",
          }}
        >{t("Document received")}
        </div>

        <div
          style={{
            marginTop: 10,
            fontSize: 14,
            lineHeight: 1.6,
            color: "#6b7280",
          }}
        >
          The scan arrived from your phone.
          Opening the saved person and latest scan…
        </div>

        <div
          style={{
            marginTop: 22,
            padding: "12px 14px",
            borderRadius: 14,
            background: "#f8fafc",
            color: "#64748b",
            fontSize: 12,
            wordBreak: "break-all",
          }}
        >
          Scan ID: {loadingHandoff.scanId}
        </div>

        <style>
          {`
            @keyframes docscan-mobile-spin {
              from { transform: rotate(0deg); }
              to { transform: rotate(360deg); }
            }
          `}
        </style>
      </div>
    </div>
  );
}
