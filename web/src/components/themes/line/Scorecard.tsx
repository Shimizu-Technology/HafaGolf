/** The day's facts, each once. Shared by the register and raffle pages. */

export interface ScorecardFact {
  label: string;
  value: string;
  detail?: string;
}

export function ScorecardFacts({ facts, className = '' }: { facts: ScorecardFact[]; className?: string }) {
  if (facts.length === 0) return null;
  return (
    <dl data-scorecard="facts" data-count={facts.length} className={`st-facts ${className}`}>
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
          {fact.detail && <dd className="st-fact-detail">{fact.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}
