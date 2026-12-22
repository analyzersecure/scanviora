/**
 * Scanviora AI UI 2.0 – cosmetic effects only.
 * React Bits-inspired spotlight follows the pointer on selected app cards.
 * Does not read OCR data, attach to user images, or modify navigation/API state.
 */
import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import "./ui2-polish.css";
import "./welcome-motion.css";
import "./light-unified.css";

const SURFACE_SELECTOR = [
  ".document-type-card", ".mobile-source-card", ".counterparty-card",
  ".history-person-card", ".contract-card", ".contract-client-header",
  ".settings-panel", ".settings-mini-card", ".cloud-file-row",
  ".cloud-connection-card", ".cloud-details-card", ".person-contract-card",
  ".person-document-card", ".person-info-card", ".review-form-panel",
  ".selected-file-panel", ".saved-contracts-section",
  ".saved-editor-preview", ".saved-editor-fields",
].join(",");

export default function UI2Polish() {
  const { pathname } = useLocation();

  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".main-content");
    if (!root) return;
    const content = root.firstElementChild as HTMLElement | null;
    if (!content) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced) {
      content.classList.remove("ui2-enter");
      // Restart the short animation on route changes without remounting pages.
      void content.offsetWidth;
      content.classList.add("ui2-enter");
    }
  }, [pathname]);

  useEffect(() => {
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!finePointer.matches || reduced.matches) return;

    let target: HTMLElement | null = null;
    let pending: number | null = null;
    let x = 0;
    let y = 0;
    const render = () => {
      pending = null;
      if (!target || !target.isConnected) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--ui2-pointer-x", `${x - rect.left}px`);
      target.style.setProperty("--ui2-pointer-y", `${y - rect.top}px`);
    };
    const onMove = (event: PointerEvent) => {
      const element = event.target;
      if (!(element instanceof Element)) return;
      const card = element.closest<HTMLElement>(SURFACE_SELECTOR);
      if (!card?.closest(".main-content") || card.closest(".document-paper")) {
        if (target) target.classList.remove("ui2-spotlight");
        target = null;
        return;
      }
      if (target !== card) {
        if (target) target.classList.remove("ui2-spotlight");
        target = card;
        target.classList.add("ui2-spotlight");
      }
      x = event.clientX;
      y = event.clientY;
      if (pending === null) pending = window.requestAnimationFrame(render);
    };
    const onLeave = () => {
      if (target) target.classList.remove("ui2-spotlight");
      target = null;
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("blur", onLeave);
    return () => {
      document.removeEventListener("pointermove", onMove);
      window.removeEventListener("blur", onLeave);
      if (pending !== null) window.cancelAnimationFrame(pending);
      onLeave();
    };
  }, []);

  return null;
}
