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
  payment_status: 'paid', payment_method: 'cash',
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

  async function save(answer: object) {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(answer));
    vi.stubGlobal('fetch', fetch);
    await act(async () => root.render(
      <EditGolferModal isOpen onClose={() => undefined} onSuccess={() => undefined} golfer={golfer} tournamentSlug="spring-open" orgSlug="org-a" entryFee={30_000} />,
    ));
    await act(async () => document.querySelector<HTMLInputElement>('input[name="payment_status"][value="unpaid"]')!.click());
    await act(async () => document.querySelector('form')!.requestSubmit());
    return JSON.parse(String(fetch.mock.calls[0][1]?.body));
  }

  it('says what the golfer owes now, in the words of the server', async () => {
    const owes = "Player One is unpaid again and owes $300.00, what the event charges today. The $10.00 recorded before no longer counts.";
    expect(await save({ message: 'Golfer updated successfully', owes_again: owes })).toMatchObject({ golfer: { payment_status: 'unpaid' } });
    expect(toast).toHaveBeenCalledWith(owes, { duration: 12_000 });
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says only that it was saved when an older API answers', async () => {
    await save({ message: 'Golfer updated successfully' });
    expect(toast).not.toHaveBeenCalled();
    expect(toast.success).toHaveBeenCalledWith('Team registration updated!');
  });
});
