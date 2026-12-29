/** Answers every API call from sample data. Nothing leaves the page. */
import { leaderboard, raffleBoard, type Scene } from './fixtures';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function installShim(scene: Scene | null) {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, window.location.href);
    if (url.origin === window.location.origin && !url.pathname.startsWith('/api/')) return realFetch(input, init);
    if (!url.pathname.startsWith('/api/') && !url.pathname.startsWith('/health')) return json({ error: 'Blocked in preview' }, 403);
    if ((init?.method || 'GET').toUpperCase() !== 'GET') return json({ error: 'This is a preview. Nothing was sent.' }, 422);
    if (!scene) return json({ upcoming: [], past: [], updated_at: null });
    if (scene.state === 'error' && !/\/tenant|organizations\/[^/]+$/.test(url.pathname)) return json({ error: 'The connection dropped' }, 500);
    const path = url.pathname.replace('/api/v1', '');
    if (path.startsWith('/tenant')) return json({ host: window.location.hostname, resolved_by: 'domain', organization: scene.organization });
    if (/^\/organizations\/[^/]+$/.test(path)) return json(scene.organization);
    if (/^\/organizations\/[^/]+\/tournaments$/.test(path)) return json(scene.tournaments);
    const event = /^\/organizations\/[^/]+\/tournaments\/([^/]+)$/.exec(path);
    if (event) {
      const found = scene.tournaments.find((item) => item.slug === event[1]);
      return found ? json(found) : json({ error: 'Tournament not found' }, 404);
    }
    if (path.endsWith('/sponsor_tiers')) return json({ sponsor_tiers: scene.tiers, payment_mode: scene.organization.payment_mode, external_checkout_url: null, allow_sponsor_check_invoice: true, checks_payable_to: scene.tournaments[0].checks_payable_to, tournament_name: scene.tournaments[0].name });
    if (path.endsWith('/leaderboard')) return json(leaderboard(scene));
    if (path.includes('/raffle/board')) return json(raffleBoard(scene));
    if (path.includes('/raffle/check_ticket')) return json({ tickets: [] });
    if (path.includes('donation')) return json({ total_raised_cents: 0, donor_count: 0, recent_donations: [], payment_mode: scene.organization.payment_mode, external_donation_url: null, tax_receipt_enabled: false, tax_org_name: null, tax_org_ein: null });
    if (path.includes('add_ons')) return json({ add_ons: [] });
    return json({ error: `No sample for ${path}` }, 404);
  };
  class QuietSocket extends EventTarget {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3;
    readyState = 0; protocol = '';
    send() {}
    close() {}
  }
  /** `?draw=1` on the TV board plays one sample draw, the way the raffle desk would send it. */
  class DrawSocket extends QuietSocket {
    protocol = 'actioncable-v1-json';
    onopen: (() => void) | null = null;
    onmessage: ((event: { data: string }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() {
      super();
      setTimeout(() => {
        this.readyState = 1;
        this.onopen?.();
        this.push({ type: 'welcome' });
      }, 50);
    }
    push(message: unknown) { this.onmessage?.({ data: JSON.stringify(message) }); }
    send(raw?: string) {
      const { command, identifier } = JSON.parse(raw || '{}');
      if (command !== 'subscribe') return;
      this.push({ type: 'confirm_subscription', identifier });
      const prize = { id: 3, name: 'Dinner for four', winner_name: 'Rey Example', winning_ticket: { ticket_number: 'S-0231' } };
      const draw = { draw_id: 'sample', prize, eligible_ticket_count: 410, preview_ticket_numbers: Array.from({ length: 16 }, (_, i) => `S-0${200 + i * 7}`), hold_on_screen: true };
      setTimeout(() => this.push({ identifier, message: { action: 'draw_started', ...draw } }), 600);
      setTimeout(() => this.push({ identifier, message: { action: 'winner_revealed', ...draw } }), 5000);
    }
  }
  const draws = new URLSearchParams(window.location.search).get('draw') === '1';
  window.WebSocket = (draws ? DrawSocket : QuietSocket) as unknown as typeof WebSocket;
}
