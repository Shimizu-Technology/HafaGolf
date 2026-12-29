import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClient } from './api';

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
