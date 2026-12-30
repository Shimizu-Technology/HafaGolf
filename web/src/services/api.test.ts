import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './api';

describe('ApiClient.getWebSocketToken', () => {
  it('returns null when no token getter is configured', async () => {
    const client = new ApiClient();
    await expect(client.getWebSocketToken()).resolves.toBeNull();
  });

  it('returns token from configured getter', async () => {
    const client = new ApiClient();
    client.setAuthTokenGetter(async () => 'token-123');

    await expect(client.getWebSocketToken()).resolves.toBe('token-123');
  });

  it('returns null when getter throws', async () => {
    const client = new ApiClient();
    client.setAuthTokenGetter(async () => {
      throw new Error('failed');
    });

    await expect(client.getWebSocketToken()).resolves.toBeNull();
  });
});

describe('ApiClient.getOrganizationTournament', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for an address no cache can answer when it needs the open places now', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const client = new ApiClient();
    await client.getOrganizationTournament('club', 'classic');
    await client.getOrganizationTournament('club', 'classic', { fresh: true });
    const [usual, fresh] = fetch.mock.calls as unknown as [string, RequestInit][];
    expect(usual[0]).toMatch(/\/tournaments\/classic$/);
    expect(fresh[0]).toMatch(/\/tournaments\/classic\?fresh=\d+$/);
    expect(fresh[1].cache).toBe('no-store');
  });
});

describe('reads of payments', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never take a saved copy, which could show an old payment as current', async () => {
    const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const client = new ApiClient();
    await client.getPaymentLink('sample-token');
    await client.getPaymentsToCheck(21);
    await client.getPaymentReport(21);
    for (const [url, options] of fetch.mock.calls as unknown as [string, RequestInit][]) {
      expect(url).toMatch(/[?&]fresh=\d+$/);
      expect(options.cache).toBe('no-store');
    }
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe('ApiClient refusals', () => {
  afterEach(() => vi.unstubAllGlobals());

  const refusal = async (response: Response) => {
    vi.stubGlobal('fetch', vi.fn(async () => response));
    return new ApiClient().createCheckoutSession('token', 30_000).catch((error: unknown) => error);
  };

  it('keeps the status and the whole answer, so a page can act on it', async () => {
    const body = { error: 'The amount changed', code: 'amount_changed', amount_cents: 31_000 };
    const error = await refusal(new Response(JSON.stringify(body), { status: 409 }));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ message: 'The amount changed', status: 409, body });
  });

  it('keeps the status when the answer is not JSON', async () => {
    const error = await refusal(new Response('<html>Bad gateway</html>', { status: 502 }));
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ message: 'Request failed', status: 502 });
  });
});

describe('ApiClient checkout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['createCheckoutSession', '/api/v1/checkout'],
    ['createSwipeSimpleCheckout', '/api/v1/checkout/swipe_simple'],
  ] as const)('%s sends the amount on the Pay button, zero included', async (method, path) => {
    for (const cents of [31_000, 0]) {
      const fetch = vi.fn(async () => new Response('{}', { status: 200 }));
      vi.stubGlobal('fetch', fetch);
      await new ApiClient()[method]('token', cents);
      const [url, options] = fetch.mock.calls[0] as unknown as [string, RequestInit];
      expect(url.endsWith(path)).toBe(true);
      expect(JSON.parse(options.body as string)).toEqual({ payment_token: 'token', expected_amount_cents: cents });
    }
  });
});
