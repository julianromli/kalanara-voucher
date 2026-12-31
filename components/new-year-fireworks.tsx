"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

interface NewYearFireworksProps {
  /** Spelled out by the biggest burst; leave out for a plain celebration. */
  text?: string;
  /** How long new rockets keep launching. */
  durationMs?: number;
  className?: string;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Spelling sparks ease to this point instead of falling. */
  target?: { x: number; y: number };
  age: number;
  life: number;
  size: number;
  color: string;
}

interface Rocket {
  x: number;
  y: number;
  vy: number;
  burstY: number;
  color: string;
  /** Size of the year this rocket spells; 0 for a plain burst. */
  fontPx: number;
}

/** Paper, mint and sage: the brand palette, no gold. */
const COLORS = ["#ffffff", "#f3e6d3", "#cfe8dd", "#b9cf9b", "#8fd3c3"];
const GRAVITY = 90;
const SPELL_AT_MS = 1100;
const SPELL_LIFE = 4.2;
/** Below this much free height the year would sit on the headline. */
const MIN_SPELL_GAP = 44;
/** Empty strip under the logo inside the nav bar. */
const NAV_PADDING = 18;
/** Seconds of travel drawn behind each spark. */
const TAIL = 0.13;

const pick = <T,>(items: readonly T[]): T =>
  items[Math.floor(Math.random() * items.length)]!;

/** Points that draw `text`, centred on (cx, cy). */
function textPoints(text: string, cx: number, cy: number, fontPx: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(fontPx * text.length * 0.72);
  canvas.height = Math.ceil(fontPx * 1.1);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.font = `700 ${fontPx}px Outfit, sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, canvas.width / 2, canvas.height / 2);
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const step = Math.max(2.5, fontPx / 30);
  const points: { x: number; y: number }[] = [];
  for (let y = 0; y < canvas.height; y += step) {
    for (let x = 0; x < canvas.width; x += step) {
      if (data[(Math.floor(y) * canvas.width + Math.floor(x)) * 4 + 3]! > 128) {
        points.push({ x: cx + x - canvas.width / 2, y: cy + y - canvas.height / 2 });
      }
    }
  }
  return points;
}

/** Decorative fireworks. Runs once, then stops drawing; off with reduced motion. */
export function NewYearFireworks({
  text,
  durationMs = 9000,
  className,
}: NewYearFireworksProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;
    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const rockets: Rocket[] = [];
    let sparks: Spark[] = [];
    let frame = 0;
    let last = performance.now();
    let elapsed = 0;
    let nextLaunch = 0;
    let spelled = !text;

    /** Where the year fits: beside the headline, or in the gap above it. */
    const spellSpot = () => {
      if (width >= 1024) {
        return { x: width * 0.76, y: height * 0.4, fontPx: Math.min(width * 0.15, 210) };
      }
      const top = canvas.getBoundingClientRect().top;
      const headline = canvas.closest("section")?.querySelector(".t-kicker");
      const header = document.querySelector("header");
      if (!headline || !header) return null;
      const from = header.getBoundingClientRect().bottom - NAV_PADDING - top;
      const gap = headline.getBoundingClientRect().top - top - from;
      if (gap < MIN_SPELL_GAP) return null;
      return { x: width / 2, y: from + gap / 2, fontPx: Math.min(gap * 1.05, width * 0.26) };
    };

    const launch = (spells: boolean) => {
      const wide = width >= 1024;
      const spot = spells ? spellSpot() : null;
      if (spells && !spot) return;
      // On phones the headline fills the hero, so bursts stay near the top.
      const burstY = spot
        ? spot.y
        : height * (wide ? 0.12 + Math.random() * 0.38 : 0.12 + Math.random() * 0.14);
      const x = spot
        ? spot.x
        : width * (wide ? 0.45 + Math.random() * 0.5 : 0.1 + Math.random() * 0.8);
      const y = height * 0.95;
      rockets.push({
        x,
        y,
        vy: (burstY - y) / 0.75,
        burstY,
        color: pick(COLORS),
        fontPx: spot?.fontPx ?? 0,
      });
    };

    const burst = ({ x, burstY, color, fontPx }: Rocket) => {
      if (fontPx > 0 && text) {
        for (const target of textPoints(text, x, burstY, fontPx)) {
          sparks.push({
            x,
            y: burstY,
            vx: 0,
            vy: 0,
            target,
            age: 0,
            life: SPELL_LIFE + Math.random() * 0.8,
            size: Math.max(1.05, fontPx / 95) * (0.8 + Math.random() * 0.4),
            color: pick(COLORS),
          });
        }
        return;
      }
      const count = 90;
      const power = Math.min(width, 900) * (0.24 + Math.random() * 0.14);
      const accent = pick(COLORS);
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2;
        const speed = power * (i % 3 === 0 ? 0.35 + Math.random() * 0.25 : 0.7 + Math.random() * 0.35);
        sparks.push({
          x,
          y: burstY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          age: 0,
          life: 1.2 + Math.random() * 0.6,
          size: 1.2 + Math.random() * 0.9,
          color: i % 3 === 0 ? accent : color,
        });
      }
    };

    const draw = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      elapsed += dt * 1000;

      if (elapsed < durationMs && elapsed >= nextLaunch) {
        launch(false);
        nextLaunch = elapsed + 380 + Math.random() * 520;
      }
      if (!spelled && elapsed >= SPELL_AT_MS) {
        spelled = true;
        launch(true);
      }

      ctx.clearRect(0, 0, width, height);
      ctx.lineCap = "round";

      for (let i = rockets.length - 1; i >= 0; i--) {
        const rocket = rockets[i]!;
        rocket.y += rocket.vy * dt;
        ctx.globalAlpha = 0.8;
        ctx.strokeStyle = rocket.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rocket.x, rocket.y);
        ctx.lineTo(rocket.x, rocket.y + 22);
        ctx.stroke();
        if (rocket.y <= rocket.burstY) {
          rockets.splice(i, 1);
          burst(rocket);
        }
      }

      sparks = sparks.filter((spark) => (spark.age += dt) < spark.life);
      for (const spark of sparks) {
        const left = 1 - spark.age / spark.life;
        if (spark.target) {
          const pull = 1 - Math.pow(0.002, dt);
          spark.x += (spark.target.x - spark.x) * pull;
          spark.y += (spark.target.y - spark.y) * pull;
          ctx.globalAlpha = Math.min(1, left * 3) * (0.75 + Math.random() * 0.25);
          ctx.fillStyle = spark.color;
          ctx.beginPath();
          ctx.arc(spark.x, spark.y, spark.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          const drag = Math.pow(0.22, dt);
          spark.vx *= drag;
          spark.vy = spark.vy * drag + GRAVITY * dt;
          spark.x += spark.vx * dt;
          spark.y += spark.vy * dt;
          // Late sparks twinkle before they go out.
          ctx.globalAlpha = left < 0.45 ? left * (0.6 + Math.random()) : left * 0.95;
          ctx.strokeStyle = spark.color;
          ctx.lineWidth = spark.size;
          ctx.beginPath();
          ctx.moveTo(spark.x, spark.y);
          ctx.lineTo(spark.x - spark.vx * TAIL, spark.y - spark.vy * TAIL);
          ctx.stroke();
        }
      }

      if (elapsed < durationMs || rockets.length > 0 || sparks.length > 0) {
        frame = requestAnimationFrame(draw);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };
    frame = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [text, durationMs]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="new-year-fireworks"
      className={cn("pointer-events-none absolute inset-0 h-full w-full", className)}
    />
  );
}
