// @vitest-environment jsdom
import { act, type ComponentProps } from 'react';
import { createRoot } from 'react-dom/client';
import toast from 'react-hot-toast';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditGolferModal } from './EditGolferModal';

const mocks = vi.hoisted(() => ({ getToken: async () => 'test-session' }));
vi.mock('@clerk/react', () => ({ useAuth: () => mocks }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const golfer = {
  id: 7, name: 'Player One', email: 'one@example.test', phone: '+16715550100', team_category: 'Male',
  payment_status: 'paid', payment_method: 'cash', updated_at: '2027-01-02T03:04:05.678Z',
} as unknown as ComponentProps<typeof EditGolferModal>['golfer'];

describe('setting a paid golfer back to unpaid', () => {
  let root: ReturnType<typeof createRoot>;
  let mount: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
  });

  afterEach(() => {
    act(() => root.unmount());
    mount.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  async function save(answer: object, edit = () => document.querySelector<HTMLInputElement>('input[name="payment_status"][value="unpaid"]')!.click()) {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json(answer));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(
      <EditGolferModal isOpen onClose={() => undefined} onSuccess={() => undefined} golfer={golfer} tournamentSlug="spring-open" orgSlug="org-a" entryFee={30_000} />,
    ));
    await act(async () => edit());
    await act(async () => document.querySelector('form')!.requestSubmit());
    return fetch.mock.calls.length ? JSON.parse(String(fetch.mock.calls[0][1]?.body)) : null;
  }

  it('says what the golfer owes now, in the words of the server', async () => {
    const owes = "Player One is unpaid again and owes $300.00, what the event charges today. The $10.00 recorded before no longer counts.";
    expect(await save({ message: 'Golfer updated successfully', owes_again: owes })).toEqual({ golfer: { payment_status: 'unpaid', payment_method: 'cash' }, seen_updated_at: '2027-01-02T03:04:05.678Z' });
    expect(toast).toHaveBeenCalledWith(owes, { duration: 12_000 });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says only that it was saved when an older API answers', async () => {
    await save({ message: 'Golfer updated successfully' });
    expect(toast).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Team registration updated!');
  });

  it('sends only what was changed, so it can not undo a payment recorded meanwhile', async () => {
    const sent = await save({}, () => {
      const name = document.querySelector<HTMLInputElement>('input[name="name"]')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Player Uno');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(sent).toEqual({ golfer: { name: 'Player Uno' }, seen_updated_at: '2027-01-02T03:04:05.678Z' });
  });

  it('sends nothing when nothing was changed', async () => {
    expect(await save({}, () => undefined)).toBeNull();
  });

  it('stays open while it is being saved', async () => {
    let arrive: (answer: Response) => void = () => {};
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { arrive = resolve; })));
    const closed = vi.fn();
    const saved = vi.fn();
    await act(async () => root.render(
      <EditGolferModal isOpen onClose={closed} onSuccess={saved} golfer={golfer} tournamentSlug="spring-open" orgSlug="org-a" entryFee={30_000} />,
    ));
    await act(async () => document.querySelector<HTMLInputElement>('input[name="payment_status"][value="unpaid"]')!.click());
    await act(async () => document.querySelector('form')!.requestSubmit());
    await act(async () => mount.querySelector<HTMLElement>('.fixed')!.click());
    for (const button of mount.querySelectorAll('button')) await act(async () => button.click());
    expect(closed).not.toHaveBeenCalled();
    await act(async () => arrive(Response.json({ golfer: { id: 7, payment_status: 'unpaid' } })));
    expect(closed).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalledWith({ id: 7, payment_status: 'unpaid' });
  });
});
