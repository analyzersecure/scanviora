import { useEffect, useRef } from 'react';

/** Animated starfield is decorative only. No dependencies or network calls. */
export default function ScanvioraStarfield() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d', { alpha: true });
    if (!canvas || !ctx) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const tones = [[180,204,255],[111,171,255],[147,194,255],[121,234,232],[240,248,255]];
    type Star = { x: number; y: number; z: number; size: number; phase: number; tone: number[] };
    let stars: Star[] = [];
    let w = 0, h = 0, focal = 650, dpr = 1, raf = 0, last = 0;
    let visible = !document.hidden, reduced = mq.matches;
    let px = 0, py = 0, tx = 0, ty = 0;
    const makeStar = (initial: boolean): Star => {
      const z = initial ? 0.18 + Math.random() * 1.25 : 1.43 + Math.random() * 0.07;
      return { z, x: (Math.random() - 0.5) * w * z / focal * 1.25,
        y: (Math.random() - 0.5) * h * z / focal * 1.25,
        size: 0.45 + Math.random() * 1.05, phase: Math.random() * 6.28,
        tone: tones[Math.floor(Math.random() * tones.length)] };
    };
    const draw = (dt: number) => {
      ctx.clearRect(0, 0, w, h);
      const factor = Math.min(2.8, dt / 16.67 || 0);
      const speed = reduced ? 0 : 0.0092 * factor;
      px += (tx - px) * Math.min(1, 0.065 * factor);
      py += (ty - py) * Math.min(1, 0.065 * factor);
      const cx = w * 0.5 + px, cy = h * 0.5 + py;
      const now = performance.now() * 0.00075;
      for (let i = 0; i < stars.length; i++) {
        let star = stars[i];
        if (speed) { star.z -= speed; if (star.z < 0.105) star = stars[i] = makeStar(false); }
        const x = cx + star.x / star.z * focal, y = cy + star.y / star.z * focal;
        if (speed && (x < -90 || x > w + 90 || y < -90 || y > h + 90)) { stars[i] = makeStar(false); continue; }
        const close = 1 - Math.min(1, star.z / 1.5);
        const opacity = Math.min(0.96, 0.30 + close * 0.55 + Math.sin(star.phase + now) * 0.09);
        const radius = Math.min(2.15, star.size * (0.56 + close * 1.25));
        const [r, g, b] = star.tone;
        if (speed) {
          const oldZ = star.z + speed * 3.8;
          ctx.beginPath(); ctx.moveTo(cx + star.x / oldZ * focal, cy + star.y / oldZ * focal);
          ctx.lineTo(x, y); ctx.lineWidth = Math.max(0.55, radius * 0.82);
          ctx.strokeStyle = `rgba(${r},${g},${b},${Math.min(0.82, opacity * 0.67)})`;
          ctx.stroke();
        }
        ctx.beginPath(); ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${r},${g},${b},${opacity})`; ctx.fill();
      }
    };
    const tick = (t: number) => {
      if (!visible || reduced) return;
      if (!last || t - last >= 31) { draw(Math.min(70, t - last || 33)); last = t; }
      raf = window.requestAnimationFrame(tick);
    };
    const schedule = () => {
      window.cancelAnimationFrame(raf); last = 0;
      if (visible && !reduced) raf = window.requestAnimationFrame(tick);
      else draw(0);
    };
    const resize = () => {
      w = window.innerWidth; h = window.innerHeight;
      focal = Math.min(950, Math.max(230, h * 0.79));
      dpr = Math.min(1.45, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      stars = Array.from({ length: w < 600 ? 175 : w < 1100 ? 285 : 440 }, () => makeStar(true));
      draw(0);
    };
    const onVisibility = () => { visible = !document.hidden; schedule(); };
    const onReduced = () => { reduced = mq.matches; schedule(); };
    const onMove = (event: PointerEvent) => {
      tx = (event.clientX / w - 0.5) * w * 0.15;
      ty = (event.clientY / h - 0.5) * h * 0.12;
    };
    const onLeave = () => { tx = 0; ty = 0; };
    resize(); schedule();
    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerleave', onLeave, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    mq.addEventListener('change', onReduced);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      mq.removeEventListener('change', onReduced);
    };
  }, []);
  return <canvas ref={canvasRef} className="scan-auth-starfield" aria-hidden="true" />;
}
