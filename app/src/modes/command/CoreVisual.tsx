import { useEffect, useRef } from "react";
import type { CommandAccent, CommandPhase, Density } from "../../state/types";

/**
 * The Command "core": a rotating particle sphere on a single 2D canvas.
 * No WebGL / three.js — a few hundred additive squares is cheap, and the
 * loop throttles to ~30 fps when idle and stops when the window is hidden.
 */
export const ACCENTS: Record<CommandAccent, { a: [number, number, number]; b: [number, number, number]; css: string; css2: string }> = {
  cyan: { a: [94, 245, 255], b: [255, 92, 214], css: "#5ef5ff", css2: "#ff5cd6" },
  magenta: { a: [255, 92, 214], b: [130, 110, 255], css: "#ff5cd6", css2: "#826eff" },
  amber: { a: [255, 190, 92], b: [255, 92, 120], css: "#ffbe5c", css2: "#ff5c78" },
};

const COUNTS: Record<Density, number> = { low: 450, medium: 850, high: 1500 };

interface Props {
  phase: CommandPhase;
  accent: CommandAccent;
  density: Density;
  pulse: number; // changes on every streamed chunk
  reducedMotion?: boolean;
  light?: boolean;
}

export function CoreVisual({ phase, accent, density, pulse, reducedMotion, light }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const live = useRef({ phase, accent, pulse, reducedMotion, light, energy: 0 });

  useEffect(() => {
    const l = live.current;
    if (pulse !== l.pulse) l.energy = Math.min(1, l.energy + 0.35);
    Object.assign(l, { phase, accent, pulse, reducedMotion, light });
  }, [phase, accent, pulse, reducedMotion, light]);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d", { alpha: true })!;
    const n = COUNTS[density];
    // Fibonacci sphere
    const pts = new Float32Array(n * 3);
    const seed = new Float32Array(n);
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i / (n - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const th = ga * i;
      pts[i * 3] = Math.cos(th) * r;
      pts[i * 3 + 1] = y;
      pts[i * 3 + 2] = Math.sin(th) * r;
      seed[i] = Math.random();
    }

    let w = 0,
      h = 0,
      dpr = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const rect = canvas.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const isPaused = () =>
      document.hidden || !document.hasFocus() || document.documentElement.dataset.paused === "1";

    let raf = 0;
    let last = performance.now();
    let t = 0;
    let rotY = 0;
    let rotX = 0.35;
    let spin = 0.15;
    let amp = 0.02;
    let mix = 0; // 0 = accent a, 1 = accent b

    const draw = (now: number, force = false) => {
      const L = live.current;
      const idle = L.phase === "idle";
      const minDt = idle ? 1000 / 30 : 1000 / 60;
      if (!force && now - last < minDt) return;
      const dt = force ? 0 : Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const rm = L.reducedMotion ? 0.25 : 1;
      t += dt * rm;

      // Ease toward phase targets.
      const target = {
        idle: { spin: 0.14, amp: 0.025, mix: 0 },
        listening: { spin: 0.3, amp: 0.09, mix: 0.15 },
        thinking: { spin: 1.1, amp: 0.06, mix: 0.35 },
        streaming: { spin: 0.55, amp: 0.05, mix: 0.1 },
        acting: { spin: 0.8, amp: 0.08, mix: 0.75 },
      }[L.phase];
      const k = 1 - Math.pow(0.04, dt);
      spin += (target.spin - spin) * k;
      amp += (target.amp - amp) * k;
      mix += (target.mix - mix) * k;
      L.energy *= Math.pow(0.08, dt);
      rotY += spin * dt * rm;
      rotX = 0.35 + Math.sin(t * 0.3) * 0.12;

      const { a, b } = ACCENTS[L.accent];
      const col = [a[0] + (b[0] - a[0]) * mix, a[1] + (b[1] - a[1]) * mix, a[2] + (b[2] - a[2]) * mix].map((c) => Math.round(L.light ? c * 0.5 : c));

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h / 2;
      const R = Math.min(w, h) * 0.2 * (1 + L.energy * 0.06 + Math.sin(t * 1.4) * 0.008);

      // Glow
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.6);
      const ga1 = L.light ? 0.22 : 0.32;
      g.addColorStop(0, `rgba(${col[0]},${col[1]},${col[2]},${ga1 + L.energy * 0.25})`);
      g.addColorStop(0.35, `rgba(${col[0]},${col[1]},${col[2]},${0.08 + L.energy * 0.08})`);
      g.addColorStop(1, `rgba(${col[0]},${col[1]},${col[2]},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - R * 1.6, cy - R * 1.6, R * 3.2, R * 3.2);

      ctx.globalCompositeOperation = L.light ? "source-over" : "lighter";
      const cyR = Math.cos(rotY),
        syR = Math.sin(rotY),
        cxR = Math.cos(rotX),
        sxR = Math.sin(rotX);
      const listenWave = L.phase === "listening" ? 1 : 0;
      for (let i = 0; i < n; i++) {
        let x = pts[i * 3],
          y = pts[i * 3 + 1],
          z = pts[i * 3 + 2];
        const s = seed[i];
        // organic displacement
        const d =
          1 +
          amp * Math.sin(y * 6 + t * 2 + s * 6.28) +
          L.energy * 0.12 * Math.sin(x * 9 - t * 8) +
          listenWave * 0.07 * Math.sin(t * 9 + y * 10);
        x *= d;
        y *= d;
        z *= d;
        // rotate Y then X
        const x1 = x * cyR - z * syR;
        const z1 = x * syR + z * cyR;
        const y1 = y * cxR - z1 * sxR;
        const z2 = y * sxR + z1 * cxR;
        const p = 2.4 / (2.4 + z2);
        const px = cx + x1 * R * p;
        const py = cy + y1 * R * p;
        const depth = (z2 + 1) / 2; // 0 front .. 1 back
        const alpha = (1 - depth) * 0.85 + 0.08;
        const size = (1 - depth) * 2.3 + 0.8;
        const tw = 0.75 + 0.25 * Math.sin(t * 3 + s * 20);
        ctx.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},${(alpha * tw).toFixed(3)})`;
        ctx.fillRect(px - size / 2, py - size / 2, size, size);
      }

      // Inner core
      ctx.globalCompositeOperation = "source-over";
      const ic = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 0.34);
      ic.addColorStop(0, L.light ? `rgba(255,255,255,0.95)` : `rgba(255,255,255,${0.85 + L.energy * 0.15})`);
      ic.addColorStop(0.4, `rgba(${col[0]},${col[1]},${col[2]},0.55)`);
      ic.addColorStop(1, `rgba(${col[0]},${col[1]},${col[2]},0)`);
      ctx.fillStyle = ic;
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.34 * (1 + L.energy * 0.25), 0, Math.PI * 2);
      ctx.fill();

      // Orbit trails while thinking/acting
      if (L.phase === "thinking" || L.phase === "acting") {
        ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},0.5)`;
        ctx.lineWidth = 1.2;
        for (let o = 0; o < 3; o++) {
          const ang = t * (1.6 + o * 0.7) + o * 2.1;
          ctx.beginPath();
          ctx.ellipse(cx, cy, R * (1.12 + o * 0.08), R * (0.32 + o * 0.1), o * 1.05 + t * 0.2, ang, ang + 1.4);
          ctx.stroke();
        }
      }
    };

    const stopLoop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const frame = (now: number) => {
      if (isPaused()) {
        raf = 0;
        return;
      }
      draw(now, false);
      raf = requestAnimationFrame(frame);
    };
    const syncLoop = () => {
      if (isPaused()) stopLoop();
      else if (!raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };

    // Draw one initial frame even if mounted unfocused, then only tick while active.
    draw(performance.now(), true);
    syncLoop();
    const mo = new MutationObserver(syncLoop);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-paused"] });
    window.addEventListener("focus", syncLoop);
    window.addEventListener("blur", syncLoop);
    document.addEventListener("visibilitychange", syncLoop);

    return () => {
      stopLoop();
      mo.disconnect();
      window.removeEventListener("focus", syncLoop);
      window.removeEventListener("blur", syncLoop);
      document.removeEventListener("visibilitychange", syncLoop);
      ro.disconnect();
    };
  }, [density]);

  return <canvas ref={ref} className="core-canvas" aria-hidden />;
}
