import { ArrowUpRight } from 'lucide-react';
import examples from '../../../content/platform-tournament-examples.json';

/** Tournament sites Shimizu Technology has built. Names and links live in content/. */
export function BuiltSites() {
  return (
    <section className="ph-sites" aria-labelledby="ph-sites-title">
      <div className="ph-wrap">
        <h2 id="ph-sites-title" className="ph-display">Made on Guam, for Guam’s tournaments.</h2>
        <p className="ph-lead">HafaGolf comes from Shimizu Technology. These are golf sites we have built here.</p>
        <ul>
          {examples.map((example) => (
            <li key={example.id}>
              <a href={example.href}>
                <span className="ph-site-logo"><img src={example.logo} alt="" width="208" height="108" loading="lazy" /></span>
                <span>
                  <b className="ph-display">{example.name}</b>
                  <span>{example.host}</span>
                </span>
                <ArrowUpRight aria-hidden="true" size={24} />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
