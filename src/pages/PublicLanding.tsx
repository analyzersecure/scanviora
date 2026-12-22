/**
 * Approved Scanviora AI Hyperjump landing V4.1.
 * Isolated iframe keeps presentation CSS, canvas and demo scripts
 * separate from the existing document-workspace application.
 * Sign-in and registration actions open the real Better Auth screen at /auth.
 */
export default function PublicLanding() {
  return (
    <main
      aria-label="Scanviora AI — landing page"
      style={{ position: "fixed", inset: 0, height: "100dvh", width: "100%", overflow: "hidden", background: "#070d19", zIndex: 100 }}
    >
      <iframe
        title="Scanviora AI — Hyperjump Experience"
        src="/scanviora-landing-v4-1.html"
        loading="eager"
        style={{ width: "100%", height: "100%", border: 0, display: "block", background: "#070d19" }}
      />
    </main>
  );
}
