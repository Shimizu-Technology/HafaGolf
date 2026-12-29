import { STATES, TENANTS } from './fixtures';

const PAGES = [['', 'Home'], ['event', 'Event'], ['register', 'Register'], ['sponsor', 'Sponsor'], ['donate', 'Donate'], ['leaderboard', 'Leaderboard'], ['raffle', 'Raffle']] as const;

export function PreviewIndex() {
  return (
    <main className="pv">
      <h1>HafaGolf public pages, preview</h1>
      <p>Sample data unless marked. Forms do not send anything.</p>
      <h2>Platform</h2>
      <ul><li><a href="/platform">Platform home</a></li><li><a href="/contact">Contact</a></li></ul>
      {TENANTS.map((tenant) => {
        const slug = tenant.tournament.slug;
        const paths: Record<string, string> = { '': '', event: slug, register: `${slug}/register`, sponsor: `${tenant.organization.slug}/tournaments/${slug}/sponsor`, donate: `${tenant.organization.slug}/tournaments/${slug}/donate`, leaderboard: `${slug}/leaderboard`, raffle: `${slug}/raffle` };
        return (
          <section key={tenant.key}>
            <h2>{tenant.label}</h2>
            <table>
              <tbody>
                {STATES.map((state) => (
                  <tr key={state}>
                    <th scope="row">{state}{tenant.real === state ? ' (as published)' : ''}</th>
                    {PAGES.map(([key, label]) => <td key={key}><a href={`/s/${tenant.key}/${state}/${paths[key]}`}>{label}</a></td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </main>
  );
}
