/**
 * White CTA on brand green (and on white, with a 1px green-tinted border).
 *
 * Built only from Tailwind utilities on tokens that already ship in the
 * production CSS (`--background`, `--primary`, `--foreground`). The previous
 * custom `.btn-light` class and `--light*` / `--color-light*` tokens were
 * dropped from the Vercel Tailwind v4 bundle even though they were present
 * in source and in a local `next build`.
 */
export const btnLightClassName = [
  "inline-flex min-h-11 max-w-full items-center justify-center gap-2",
  "whitespace-nowrap",
  "rounded-lg border border-primary/20 bg-background",
  "px-6 py-3 text-base font-medium tracking-[-0.01em] text-primary",
  "shadow-sm touch-manipulation",
  "transition-[background-color,transform] duration-150 ease-out",
  "[@media(hover:hover)_and_(pointer:fine)]:hover:bg-[color-mix(in_oklch,var(--primary)_8%,var(--background))]",
  "active:bg-[color-mix(in_oklch,var(--primary)_14%,var(--background))] active:scale-[0.97]",
  "motion-reduce:active:scale-100",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
  "focus-visible:outline-foreground focus-visible:shadow-[0_0_0_2px_var(--background)]",
].join(" ");
