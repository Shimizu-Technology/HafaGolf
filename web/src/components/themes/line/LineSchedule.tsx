import { RevealOnScroll } from '../../RevealOnScroll';

export function LineSchedule({ schedule, showTrail }: { schedule: string[]; showTrail: boolean }) {
  if (!showTrail) {
    return (
      <ol className="mt-8 max-w-2xl list-none divide-y divide-[color:var(--line-rule)] border-y border-[color:var(--line-rule)] p-0">
        {schedule.map((line, index) => <li key={index} className="py-3 text-base">{line}</li>)}
      </ol>
    );
  }

  return (
    <div className="relative mt-8 max-w-2xl">
      <RevealOnScroll className="line-mission-trail" distancePx={0} durationMs={240}>
        <span aria-hidden="true" className="line-mission-trail-rule" />
      </RevealOnScroll>
      <ol className="m-0 list-none divide-y divide-[color:var(--line-rule)] pl-7">
        {schedule.map((line, index) => (
          <li key={index} className="relative py-4 text-base font-semibold">
            <span className="line-mission-trail-stop" aria-hidden="true">✦</span>
            {line}
          </li>
        ))}
      </ol>
    </div>
  );
}
