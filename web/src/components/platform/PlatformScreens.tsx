import type { ReactNode } from 'react';

/** A real screenshot of the product, taken with sample data, in a plain phone. */
export function PhoneShot({ src, alt, className = '' }: { src: string; alt: string; className?: string }) {
  return (
    <div className={`ph-phone ph-phone--shot ${className}`}>
      <img src={src} alt={alt} width={780} height={1688} loading="lazy" decoding="async" />
    </div>
  );
}

export function BigScreen({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="ph-screen">
      <img src={src} alt={alt} width={1920} height={1080} loading="lazy" decoding="async" />
    </div>
  );
}

export function DayStep({ when, title, children, media, tone }: {
  when: string;
  title: string;
  children: ReactNode;
  media: ReactNode;
  tone: 'light' | 'green' | 'white' | 'night';
}) {
  return (
    <li className={`ph-step ph-step--${tone}`}>
      <div className="ph-wrap ph-step-grid">
        <div className="ph-step-copy">
          <p className="ph-when">{when}</p>
          <h3 className="ph-display">{title}</h3>
          {children}
        </div>
        <div className="ph-step-media">{media}</div>
      </div>
    </li>
  );
}
