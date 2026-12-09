// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScorecardPage } from '../pages/ScorecardPage';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockGetToken = vi.fn().mockResolvedValue('admin-test-token');
const mockOrg = { id: 'org-1', slug: 'island-golf', name: 'Island Golf' };

vi.mock('../hooks/useAuthToken', () => ({
  useAuthToken: () => ({
    getToken: mockGetToken,
    isAuthenticated: true,
    authType: 'clerk',
    isClerkAuth: true,
    isGolferAuth: false,
  }),
}));

vi.mock('../components/OrganizationProvider', () => ({
  useOrganization: () => ({
    organization: mockOrg,
    isLoading: false,
  }),
}));

describe('Admin scoring route (ScorecardPage without GolferAuthProvider)', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/tournaments/spring-classic')) {
        return new Response(
          JSON.stringify({
            id: 42,
            name: 'Spring Classic 2027',
            total_holes: 18,
            total_par: 72,
            tournament_format: 'scramble',
            team_size: 2,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/api/v1/groups?tournament_id=42')) {
        return new Response(
          JSON.stringify({
            groups: [
              {
                id: 7,
                group_number: 1,
                hole_position_label: '1A',
                golfers: [{ id: 10, name: 'Avery Lindqvist' }],
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders /admin/events/:tournamentSlug/scoring without throwing when mounted outside GolferAuthProvider', async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/admin/events/spring-classic/scoring']}>
          <Routes>
            <Route path="/admin/events/:tournamentSlug/scoring" element={<ScorecardPage />} />
          </Routes>
        </MemoryRouter>
      );
    });

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(container.querySelector('[data-testid="scoring-group-picker"]')).not.toBeNull();
    expect(container.textContent).toContain('Spring Classic 2027');
    expect(container.textContent).toContain('Group 1');
    expect(container.textContent).toContain('Avery Lindqvist');
  });
});
