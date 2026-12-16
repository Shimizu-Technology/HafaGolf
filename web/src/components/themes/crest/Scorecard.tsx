import { useEffect, useRef } from 'react';

/**
 * The scorecard: crest-classic's own device. `ScorecardFacts` holds the day's
 * facts once each; `HoleCard` is the 18-hole card with the optional scroll-drawn
 * "shotgun line" (the pack's one signature moment).
 */

export interface ScorecardFact {
  label: string;
  value: string;
  detail?: string;
}

export function ScorecardFacts({ facts, className = '' }: { facts: ScorecardFact[]; className?: string }) {
  if (facts.length === 0) return null;
  const desktopCols =
    facts.length >= 5 ? 'lg:grid-cols-5' : facts.length === 4 ? 'lg:grid-cols-4' : facts.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2';
  return (
    <dl
      data-scorecard="facts"
      className={`crest-card grid grid-cols-2 ${desktopCols} ${className}`}
      style={{ gap: '1px', background: 'var(--crest-gold-soft)' }}
    >
      {facts.map((fact, index) => (
        <div
          key={fact.label}
          className={`bg-[color:var(--crest-maroon)] px-4 py-3.5 sm:px-5 sm:py-4 ${
            facts.length % 2 === 1 && index === facts.length - 1 ? 'col-span-2 lg:col-span-1' : ''
          }`}
        >
          <dt className="crest-label text-[color:var(--crest-gold)]">{fact.label}</dt>
          <dd className="crest-num mt-1.5 text-2xl leading-none text-white sm:text-[1.7rem]">{fact.value}</dd>
          {fact.detail && <dd className="mt-1.5 text-sm leading-snug text-white/70">{fact.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : true;
}

/**
 * Scroll-linked progress for the shotgun line. Writes a CSS variable directly on
 * each row's line (no React state), listens only while the card is on screen,
 * and stays fully drawn (still version) under reduced motion or without IO.
 */
function useShotgunLine(enabled: boolean) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!enabled || !container || prefersReducedMotion() || typeof IntersectionObserver === 'undefined') return;
    const lines = Array.from(container.querySelectorAll<HTMLElement>('[data-shotgun-line]'));
    if (lines.length === 0) return;

    let frame = 0;
    let listening = false;

    const paint = () => {
      frame = 0;
      const rect = container.getBoundingClientRect();
      const vh = window.innerHeight || 1;
      const start = vh * 0.88;
      const end = vh * 0.38;
      const raw = (start - rect.top) / (start - end);
      const progress = Math.min(1, Math.max(0, raw));
      const segment = 1 / lines.length;
      lines.forEach((line, index) => {
        const local = Math.min(1, Math.max(0, (progress - index * segment) / segment));
        line.style.setProperty('--crest-line-progress', local.toFixed(3));
      });
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(paint);
    };
    const startListening = () => {
      if (listening) return;
      listening = true;
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onScroll, { passive: true });
      onScroll();
    };
    const stopListening = () => {
      if (!listening) return;
      listening = false;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) startListening();
          else if (listening) {
            stopListening();
            onScroll();
          }
        }
      },
      { rootMargin: '10% 0px 10% 0px' }
    );
    observer.observe(container);

    return () => {
      observer.disconnect();
      stopListening();
      if (frame) window.cancelAnimationFrame(frame);
      lines.forEach((line) => line.style.removeProperty('--crest-line-progress'));
    };
  }, [enabled]);

  return containerRef;
}

interface HoleCardProps {
  totalHoles?: number | null;
  /** Draw the scroll-linked shotgun line (event page only). */
  signature?: boolean;
  tone?: 'paper' | 'deep';
  caption?: string;
}

function chunkHoles(total: number): { label: string; holes: number[] }[] {
  const rows: { label: string; holes: number[] }[] = [];
  for (let start = 1; start <= total; start += 9) {
    const holes = Array.from({ length: Math.min(9, total - start + 1) }, (_, i) => start + i);
    const label = rows.length === 0 ? 'Out' : rows.length === 1 ? 'In' : `${start}–${start + holes.length - 1}`;
    rows.push({ label, holes });
  }
  return rows;
}

export function HoleCard({ totalHoles, signature = false, tone = 'paper', caption }: HoleCardProps) {
  const total = Math.min(36, Math.max(1, totalHoles || 18));
  const rows = chunkHoles(total);
  const containerRef = useShotgunLine(signature);
  const deep = tone === 'deep';

  return (
    <figure className="m-0">
      <div
        ref={containerRef}
        data-scorecard="holes"
        data-signature={signature ? 'shotgun-line' : undefined}
        className={`flex flex-col gap-3 lg:flex-row lg:gap-0 ${deep ? 'text-white' : 'text-[color:var(--crest-ink)]'}`}
      >
        {rows.map((row) => (
          <div
            key={row.label}
            className={`flex min-w-0 flex-1 border ${
              deep ? 'border-[color:var(--crest-gold-soft)]' : 'border-[color:var(--crest-line-strong)]'
            } lg:[&:not(:first-child)]:border-l-0`}
          >
            <div
              className={`flex w-12 shrink-0 flex-col items-center justify-center border-r sm:w-14 ${
                deep ? 'border-[color:var(--crest-gold-soft)] bg-white/5' : 'border-[color:var(--crest-line-strong)] bg-white/60'
              }`}
            >
              <span className={`crest-label ${deep ? 'text-[color:var(--crest-gold)]' : 'text-[color:var(--crest-maroon)]'}`}>
                {row.label}
              </span>
              <span className={`crest-num text-sm ${deep ? 'text-white/70' : 'crest-muted'}`}>{row.holes.length}</span>
            </div>
            <ol className="crest-holes relative m-0 min-w-0 flex-1 list-none p-0" aria-label={`Holes ${row.holes[0]} to ${row.holes[row.holes.length - 1]}`}>
              {row.holes.map((hole) => (
                <li
                  key={hole}
                  className={`crest-hole ${deep ? '!border-[color:var(--crest-gold-soft)]' : ''}`}
                >
                  <span className="crest-num text-lg sm:text-xl lg:text-2xl">{hole}</span>
                </li>
              ))}
              {signature && <span aria-hidden="true" data-shotgun-line className="crest-shotgun-line" />}
            </ol>
          </div>
        ))}
      </div>
      {caption && (
        <figcaption className={`mt-3 text-sm ${deep ? 'text-white/70' : 'crest-muted'}`}>{caption}</figcaption>
      )}
    </figure>
  );
}
