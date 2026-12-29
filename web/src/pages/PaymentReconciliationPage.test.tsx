// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganizationProvider } from '../components/OrganizationProvider';
import { PaymentReconciliationPage } from './PaymentReconciliationPage';
import { api } from '../services/api';
import { useOrganizationStore } from '../stores/organizationStore';

const mocks = vi.hoisted(() => ({ getToken: async () => 'test-session' }));
vi.mock('../hooks/useAuthToken', () => ({ useAuthToken: () => mocks }));

const org = { id: '1', name: 'Organization A', slug: 'org-a' };
const golfer = {
  id: 7, name: 'Player One', partner_name: null, email: '', phone: '', created_at: '2027-01-01T00:00:00Z',
  registration_status: 'confirmed', payment_status: 'unpaid', payment_amount_cents: 10_000,
};

describe('marking an entry paid by hand', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.setItem('hafagolf-organization', JSON.stringify({ version: 0, state: { organization: org } }));
    await useOrganizationStore.persist.rehydrate();
    vi.spyOn(api, 'getAdminOrganizations').mockResolvedValue([org]);
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
    useOrganizationStore.getState().clearOrganization();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function markPaid(row: object) {
    const sent: Array<Record<string, unknown>> = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/mark_paid')) sent.push(JSON.parse(String(init?.body)));
      return Response.json({ tournament: { id: 21, name: 'Spring Open', entry_fee: 15_000 }, golfers: [row] });
    }));
    const router = createMemoryRouter([{
      path: '/admin/events/:tournamentSlug/payments',
      element: <OrganizationProvider mode="admin"><PaymentReconciliationPage /></OrganizationProvider>,
    }], { initialEntries: ['/admin/events/spring-open/payments?org=org-a'] });
    await act(async () => root.render(<RouterProvider router={router} />));

    const press = async (label: RegExp, within: ParentNode = mount) => {
      const button = [...within.querySelectorAll('button')].reverse().find((b) => label.test(b.textContent ?? ''));
      await act(async () => button!.click());
    };
    await press(/mark/i);
    const amount = mount.querySelector<HTMLInputElement>('#mark-paid-amount')!;
    const shown = amount.value;
    await press(/confirm|mark as paid|save/i, amount.closest('.fixed')!);
    return { shown, sent };
  }

  it('starts from the agreed total for every payment method, and saves the amount on screen', async () => {
    const { shown, sent } = await markPaid({ ...golfer, amount_due_cents: 8_000 });
    expect(shown).toBe('80.00');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ payment_method: 'swipesimple', payment_amount_cents: 8_000 });
  });

  it('makes up no amount when the API did not send one', async () => {
    const { shown, sent } = await markPaid(golfer);
    expect(shown).toBe('');
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toHaveProperty('payment_amount_cents');
  });
});
