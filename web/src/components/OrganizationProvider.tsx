import { useEffect, useState } from 'react';
import { useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useOrganizationStore } from '../stores/organizationStore';
import { api } from '../services/api';
import type { Organization } from '../stores/organizationStore';
import { OffseasonPage } from '../pages/OffseasonPage';
import { PublicMessage } from './themes/sites/PublicMessage';
import { AlertTriangle } from 'lucide-react';
import { isPlatformConsolePath } from '../utils/adminRoutes';
import { useApplyBranding } from '../utils/branding';

interface OrganizationProviderProps {
  children: React.ReactNode;
  fallbackPath?: string;
  orgSlug?: string;
  isPublicRoute?: boolean;
  mode?: 'public' | 'admin';
}

/**
 * Selects the active organization for an authenticated admin session.
 * Never depends on hostname so admin routes work on ADMIN_ORIGIN.
 */
export function selectAdminOrganization(
  accessible: Organization[],
  currentSlug?: string | null,
  preferredSlug?: string | null
): Organization | null {
  if (accessible.length === 0) return null;

  if (preferredSlug) {
    const preferred = accessible.find((org) => org.slug === preferredSlug);
    if (preferred) return preferred;
  }

  if (currentSlug) {
    const current = accessible.find((org) => org.slug === currentSlug);
    if (current) return current;
  }

  return accessible[0];
}

/**
 * Determines whether a public OrganizationProvider should hold rendering children
 * until host-based or explicit-slug tenant resolution completes for the current target,
 * preventing child pages from firing premature `/organizations/default/...` requests or
 * flashing a previously persisted organization from localStorage.
 */
export function shouldShowPublicOrganizationLoading(
  currentTargetKey: string,
  resolvedTargetKey: string | null,
  isLoading: boolean
): boolean {
  if (resolvedTargetKey !== currentTargetKey) return true;
  return isLoading;
}

/**
 * Platform-level Super Admin routes (/admin/platform) should always wear neutral HafaGolf
 * platform branding instead of whichever client organization was last active.
 */
export function shouldUseNeutralAdminBranding(mode: 'public' | 'admin', pathname: string): boolean {
  return mode === 'admin' && isPlatformConsolePath(pathname);
}

/**
 * OrganizationProvider resolves organization context from:
 * - mode="admin": authenticated GET /api/v1/admin/organizations (never host-based)
 * - mode="public":
 *   1. Explicit orgSlug prop or URL :orgSlug parameter
 *   2. Current host via GET /api/v1/tenant (custom domain routing via X-Tenant-Host)
 */
export function OrganizationProvider({
  children,
  fallbackPath = '/admin/login',
  orgSlug: propOrgSlug,
  isPublicRoute = false,
  mode = 'public',
}: OrganizationProviderProps) {
  const { orgSlug: paramOrgSlug } = useParams<{ orgSlug: string }>();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const explicitSlug = propOrgSlug || (mode === 'admin' ? searchParams.get('org') : paramOrgSlug) || null;
  const useNeutralPlatformBranding = shouldUseNeutralAdminBranding(mode, pathname);
  const navigate = useNavigate();
  const {
    organization,
    setOrganization,
    setAccessibleOrganizations,
    setLoading,
    setError,
    isLoading,
    error,
  } = useOrganizationStore();

  const [adminResolution, setAdminResolution] = useState<{
    requestedSlug: string | null;
    error: string | null;
  } | null>(null);
  const publicTargetKey = explicitSlug
    ? `slug:${explicitSlug}`
    : `host:${typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : ''}`;
  const [publicResolution, setPublicResolution] = useState<{
    targetKey: string;
    error: string | null;
  } | null>(null);
  const adminResolutionMatches = Boolean(adminResolution && (
    adminResolution.requestedSlug === explicitSlug || (!explicitSlug && !adminResolution.error)
  ));
  const adminLoading = !adminResolutionMatches;
  const adminError = adminResolutionMatches ? adminResolution?.error : null;
  const publicLoading = shouldShowPublicOrganizationLoading(
    publicTargetKey,
    publicResolution?.targetKey ?? null,
    isLoading
  );
  const publicError = publicResolution?.targetKey === publicTargetKey
    ? publicResolution.error || (error && !organization ? error : null)
    : null;

  useApplyBranding(
    mode === 'admin'
      ? (useNeutralPlatformBranding || adminLoading || adminError ? null : organization)
      : (publicLoading || publicError ? null : organization)
  );

  useEffect(() => {
    if (mode !== 'admin' || adminResolutionMatches) return;
    let cancelled = false;

    async function loadAdminOrganization() {
      try {
        const accessible = (await api.getAdminOrganizations()) as Organization[];
        if (cancelled) return;

        const storedSlug = useOrganizationStore.getState().organization?.slug;
        const selected = selectAdminOrganization(accessible, storedSlug, explicitSlug);
        setAccessibleOrganizations(accessible);
        if (explicitSlug && selected?.slug !== explicitSlug) {
          setAdminResolution({ requestedSlug: explicitSlug, error: 'You do not have access to the organization in this link.' });
          return;
        }

        setOrganization(selected);
        setAdminResolution({ requestedSlug: explicitSlug, error: null });
      } catch (err: unknown) {
        if (cancelled) return;
        console.error('Failed to load accessible organizations:', err);
        setAdminResolution({
          requestedSlug: explicitSlug,
          error: err instanceof Error ? err.message : 'Failed to load organizations',
        });
      }
    }

    void loadAdminOrganization();
    return () => { cancelled = true; };
  }, [adminResolutionMatches, explicitSlug, mode, setAccessibleOrganizations, setOrganization]);

  useEffect(() => {
    if (mode !== 'public') return;
    let cancelled = false;

    async function fetchOrganization() {
      const storedOrg = useOrganizationStore.getState().organization;

      const needsLoad = !storedOrg || (explicitSlug && storedOrg.slug !== explicitSlug);
      if (needsLoad) {
        setError(null);
        setLoading(true);
      }

      try {
        if (explicitSlug) {
          const response = await api.get<Organization>(`/organizations/${explicitSlug}`);
          if (!cancelled) {
            setOrganization(response.data);
            setPublicResolution({ targetKey: publicTargetKey, error: null });
          }
        } else {
          const tenant = await api.resolveTenant();
          if (!cancelled) {
            setOrganization(tenant.organization as Organization);
            setPublicResolution({ targetKey: publicTargetKey, error: null });
          }
        }
      } catch (err: unknown) {
        if (cancelled) return;
        console.error('Failed to fetch organization:', err);
        const message = err instanceof Error ? err.message : 'Failed to load organization';
        if (message.includes('not found') || message.includes('404')) {
          setError('Organization not found');
          setPublicResolution({ targetKey: publicTargetKey, error: 'Organization not found' });
          if (fallbackPath) {
            navigate(fallbackPath, { replace: true });
          }
        } else {
          setError(message);
          setPublicResolution({ targetKey: publicTargetKey, error: message });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    fetchOrganization();

    return () => {
      cancelled = true;
    };
  }, [explicitSlug, fallbackPath, mode, navigate, publicTargetKey, setError, setLoading, setOrganization]);

  if (mode === 'public' && publicLoading) return <PublicMessage loading title="Loading" />;

  if (mode === 'public' && publicError) {
    return (
      <PublicMessage title="Organization Not Found" action={explicitSlug ? { label: 'Go to the home page', to: '/' } : undefined}>
        We could not find an organization for this address. Check the link, or contact your event organizer.
      </PublicMessage>
    );
  }

  if (mode === 'admin' && adminLoading) {
    return (
      <div data-static-flow role="status" className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading...</p>
        </div>
      </div>
    );
  }

  if (mode === 'admin' && adminError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100">
        <div className="text-center max-w-md mx-auto px-6">
          <div className="w-20 h-20 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6">
            <AlertTriangle className="w-10 h-10 text-red-500" />
          </div>
          <h1 className="text-2xl font-bold text-gray-900 mb-3">
            Unable to Load Organizations
          </h1>
          <p className="text-gray-500 mb-8 leading-relaxed">
            {adminError}
          </p>
          <button
            onClick={() => {
              if (explicitSlug) {
                navigate('/admin');
              } else {
                setAdminResolution(null);
              }
            }}
            className="min-h-[48px] rounded-xl bg-brand-600 px-6 py-3 font-semibold text-brand-foreground shadow-lg hover:bg-brand-700"
          >
            {explicitSlug ? 'Back to dashboard' : 'Try again'}
          </button>
        </div>
      </div>
    );
  }

  if (isPublicRoute && organization?.offseason_enabled) {
    return <OffseasonPage organization={organization} />;
  }

  return <>{children}</>;
}

/**
 * Hook to get current organization and admin switcher state from context
 */
export function useOrganization() {
  const { organization, accessibleOrganizations, setOrganization, setAccessibleOrganizations, isLoading, error } =
    useOrganizationStore();
  return { organization, accessibleOrganizations, setOrganization, setAccessibleOrganizations, isLoading, error };
}
