import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { ArrowUpRight } from 'lucide-react';
import examples from '../../../content/platform-tournament-examples.json';

export function StyleSwitcher() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [interacted, setInteracted] = useState(false);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function select(index: number) {
    setInteracted(true);
    setActiveIndex(index);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const moves: Record<string, number> = {
      ArrowRight: (activeIndex + 1) % examples.length,
      ArrowLeft: (activeIndex + examples.length - 1) % examples.length,
      Home: 0,
      End: examples.length - 1,
    };
    const next = moves[event.key];
    if (typeof next !== 'number') return;
    event.preventDefault();
    select(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <section className="ph-sheet" aria-labelledby="ph-sheet-title" data-interacted={interacted ? "" : undefined}>
      <div className="ph-sheet-head">
        <p className="ph-label">The tee sheet</p>
        <h2 className="ph-display" id="ph-sheet-title">Tournament sites</h2>
      </div>
      <div role="tablist" aria-label="Tournament style" className="ph-sheet-tabs">
        {examples.map((example, index) => (
          <button
            key={example.id}
            ref={(el) => { tabRefs.current[index] = el; }}
            type="button"
            role="tab"
            id={`ph-style-tab-${example.id}`}
            aria-selected={index === activeIndex}
            aria-controls={`ph-style-panel-${example.id}`}
            tabIndex={index === activeIndex ? 0 : -1}
            onClick={() => select(index)}
            onKeyDown={onKeyDown}
          >
            <img src={example.logo} alt="" width="104" height="54" />
            <span className="ph-label">{example.label}</span>
          </button>
        ))}
      </div>
      {examples.map((example, index) => (
        <div
          key={example.id}
          id={`ph-style-panel-${example.id}`}
          role="tabpanel"
          tabIndex={0}
          aria-labelledby={`ph-style-tab-${example.id}`}
          hidden={index !== activeIndex}
          className="ph-sheet-panel"
        >
          <div className="ph-sheet-selection">
            <div>
              <h3 className="ph-display">{example.name}</h3>
              <p>{example.host}</p>
            </div>
            <a href={example.href}>
              Visit site <span className="sr-only">for {example.name}</span>
              <ArrowUpRight aria-hidden="true" size={16} />
            </a>
          </div>
        </div>
      ))}
    </section>
  );
}
