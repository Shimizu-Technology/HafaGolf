import { Suspense, useEffect, useState } from 'react';
import { createRoutesFromElements, matchPath, Navigate, Outlet, Route, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { ExternalLink } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OrganizationProvider } from './components/OrganizationProvider';
import { GolferAuthProvider } from './contexts/GolferAuthContext';
import { ScrollToTop } from './components/ScrollToTop';
import { PostHogPageView } from './providers/PostHogProvider';
import { api } from './services/api';
import { useOrganizationStore } from './stores/organizationStore';
import {
  buildAdminRedirectUrl,
  isAdminHost,
  isLocalDevHost,
  isPlatformHomeUrl,
  shouldRenderPlatformHome,
} from './utils/adminHost';
import { lazyPage } from './utils/pageFiles';

// Import public pages directly (NOT via ./pages barrel) so admin pages and @clerk/react
// are completely excluded from the public client domain bundle.
import { OrgTournamentPage } from './pages/OrgTournamentPage';
import { OrganizationLandingPage } from './pages/OrganizationLandingPage';

// Keep secondary public flows off the tournament's initial route bundle.
const OrgRegistrationPage = lazyPage('OrgRegistrationPage', () =>
  import('./pages/OrgRegistrationPage').then((module) => ({ default: module.OrgRegistrationPage }))
);
const SponsorCheckoutPage = lazyPage('SponsorCheckoutPage', () =>
  import('./pages/SponsorCheckoutPage').then((module) => ({ default: module.SponsorCheckoutPage }))
);
const DonationsPage = lazyPage('DonationsPage', () =>
  import('./pages/DonationsPage').then((module) => ({ default: module.DonationsPage }))
);

const RaffleBoardPage = lazyPage('RaffleBoardPage', () =>
  import('./pages/RaffleBoardPage').then((module) => ({ default: module.RaffleBoardPage }))
);

const SponsorPortalPage = lazyPage('SponsorPortalPage', () =>
  import('./pages/SponsorPortalPage').then((module) => ({ default: module.SponsorPortalPage }))
);
const OrgRegistrationSuccessPage = lazyPage('OrgRegistrationSuccessPage', () =>
  import('./pages/OrgRegistrationSuccessPage').then((module) => ({ default: module.OrgRegistrationSuccessPage }))
);
const GolferDashboardPage = lazyPage('GolferDashboardPage', () =>
  import('./pages/GolferDashboardPage').then((module) => ({ default: module.GolferDashboardPage }))
);
const ScorecardPage = lazyPage('ScorecardPage', () =>
  import('./pages/ScorecardPage').then((module) => ({ default: module.ScorecardPage }))
);
const PaymentSuccessPage = lazyPage('PaymentSuccessPage', () =>
  import('./pages/PaymentSuccessPage').then((module) => ({ default: module.PaymentSuccessPage }))
);
const PaymentLinkPage = lazyPage('PaymentLinkPage', () =>
  import('./pages/PaymentLinkPage').then((module) => ({ default: module.PaymentLinkPage }))
);
const PaymentCancelPage = lazyPage('PaymentCancelPage', () =>
  import('./pages/PaymentCancelPage').then((module) => ({ default: module.PaymentCancelPage }))
);
const GolferLoginPage = lazyPage('GolferLoginPage', () =>
  import('./pages/GolferLoginPage').then((module) => ({ default: module.GolferLoginPage }))
);
const GolferVerifyPage = lazyPage('GolferVerifyPage', () =>
  import('./pages/GolferVerifyPage').then((module) => ({ default: module.GolferVerifyPage }))
);
const LazyAdminRoutesApp = lazyPage('admin', () => import('./admin/AdminRoutesApp'));
const LazyLeaderboardPage = lazyPage('LeaderboardPage', () =>
  import('./pages/LeaderboardPage').then((module) => ({ default: module.LeaderboardPage }))
);
// The platform homepage (and its editorial motion) loads only where it renders, so tenant sites never fetch it.
const LazyPlatformHomePage = lazyPage('PlatformHomePage', () =>
  import('./pages/PlatformHomePage').then((module) => ({ default: module.PlatformHomePage }))
);
const LazyPrivacyPolicyPage = lazyPage('PrivacyPolicyPage', () =>
  import('./pages/PrivacyPolicyPage').then((module) => ({ default: module.PrivacyPolicyPage }))
);
const LazyTermsOfServicePage = lazyPage('TermsOfServicePage', () =>
  import('./pages/TermsOfServicePage').then((module) => ({ default: module.TermsOfServicePage }))
);
const LazyContactPage = lazyPage('ContactPage', () =>
  import('./pages/ContactPage').then((module) => ({ default: module.ContactPage }))
);

function TenantPublicWrapper({ children }: { children: React.ReactNode }) {
  const { search } = useLocation();
  const localOrgOverride = isLocalDevHost(window.location.hostname)
    ? (new URLSearchParams(search).get('org')?.trim() ||
        (import.meta.env.VITE_DEFAULT_ORG_SLUG as string | undefined)?.trim() ||
        undefined)
    : undefined;

  return (
    <OrganizationProvider isPublicRoute fallbackPath="" orgSlug={localOrgOverride}>
      {children}
    </OrganizationProvider>
  );
}

function PublicPageSuspense({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-brand-50 px-6 pt-16 text-brand-900">
          <p role="status" className="mx-auto max-w-lg border-t border-accent-600/50 pt-4 font-theme-heading text-sm font-semibold uppercase tracking-widest">
            Loading page…
          </p>
        </div>
      }
    >
      {children}
    </Suspense>
  );
}

function DeferredPublicPage({ children }: { children: React.ReactNode }) {
  return <TenantPublicWrapper><PublicPageSuspense>{children}</PublicPageSuspense></TenantPublicWrapper>;
}

function AdminOriginRedirect() {
  const location = useLocation();
  const storedOrgSlug = useOrganizationStore((state) => state.organization?.slug);
  const existingOrgParam = new URLSearchParams(location.search).get('org');
  const [resolvedSlug, setResolvedSlug] = useState<string | undefined>(storedOrgSlug);
  const [readyToRedirect, setReadyToRedirect] = useState<boolean>(Boolean(storedOrgSlug || existingOrgParam));

  useEffect(() => {
    if (storedOrgSlug || existingOrgParam) {
      setResolvedSlug(storedOrgSlug);
      setReadyToRedirect(true);
      return;
    }

    let cancelled = false;
    api
      .resolveTenant()
      .then((res) => {
        if (!cancelled && res.organization?.slug) {
          setResolvedSlug(res.organization.slug);
        }
      })
      .catch(() => {
        // Proceed with redirect even if host lookup fails
      })
      .finally(() => {
        if (!cancelled) {
          setReadyToRedirect(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [storedOrgSlug, existingOrgParam]);

  const targetUrl = buildAdminRedirectUrl(
    location.pathname,
    location.search,
    location.hash,
    undefined,
    resolvedSlug
  );

  useEffect(() => {
    if (!readyToRedirect) return;
    window.location.replace(targetUrl);
  }, [readyToRedirect, targetUrl]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-neutral-50 px-6">
      <div className="max-w-md text-center">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" />
        <h1 className="mt-4 text-lg font-semibold text-neutral-900">Redirecting to Admin Console…</h1>
        <p className="mt-2 text-sm text-neutral-600">
          Tournament administration is hosted on the HafaGolf admin portal.
        </p>
        <a
          href={targetUrl}
          className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          <span>Continue to Admin Console</span>
          <ExternalLink className="h-4 w-4" />
        </a>
      </div>
    </main>
  );
}

function AdminBoundaryRoute() {
  if (!isAdminHost()) {
    return <AdminOriginRedirect />;
  }

  return (
    <Suspense
      fallback={
        <div data-static-flow className="min-h-screen flex items-center justify-center bg-neutral-50">
          <div className="text-center">
            <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" />
            <p className="mt-4 text-sm text-neutral-600">Loading Admin Console…</p>
          </div>
        </div>
      }
    >
      <LazyAdminRoutesApp />
    </Suspense>
  );
}

function DeferredPlatformPage({ children }: { children: React.ReactNode }) {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-[#085d8d] p-6 text-white">
        <p role="status">Loading HafaGolf…</p>
      </div>
    }>
      {children}
    </Suspense>
  );
}

function PlatformHomeRoute() {
  return <DeferredPlatformPage><LazyPlatformHomePage /></DeferredPlatformPage>;
}

function RootRoute() {
  const { search } = useLocation();
  if (shouldRenderPlatformHome(window.location.hostname, search)) {
    return <PlatformHomeRoute />;
  }

  return (
    <TenantPublicWrapper>
      <OrganizationLandingPage />
    </TenantPublicWrapper>
  );
}

function AppLayout() {
  const { pathname, search } = useLocation();
  const normalizedPath = pathname.toLowerCase();
  const params = new URLSearchParams(search);
  const displayMode = params.get('display');
  const isRaffleBoard = matchPath('/:tournamentSlug/raffle', pathname) ||
    matchPath('/admin/events/:tournamentSlug/raffle/projector', pathname);
  const isRaffleTvMode = isRaffleBoard &&
    (displayMode === 'tv' || displayMode === 'projector' || params.get('operator') === '1');
  const isPlatformPage = ['/privacy', '/terms', '/contact'].includes(normalizedPath.replace(/\/+$/, '')) ||
    isPlatformHomeUrl(window.location.hostname, pathname, search);
  const isStaticFlow =
    normalizedPath === '/admin' ||
    normalizedPath.startsWith('/admin/') ||
    normalizedPath === '/sponsor-portal' ||
    normalizedPath.startsWith('/sponsor-portal/');
  return (
    <ErrorBoundary>
      <PostHogPageView />
      {!isStaticFlow && <ScrollToTop />}
      <div data-static-flow={isStaticFlow || undefined} className="min-h-screen flex flex-col">
        <Toaster position="top-right" />
        <Outlet />
      {!isRaffleTvMode && !isPlatformPage && (
      <footer data-public-shell-footer className="py-4 text-center border-t border-gray-100 bg-white mt-auto">
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-gray-600">
          <a
            href="https://shimizu-technology.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-1 hover:text-gray-900 transition-colors duration-200"
          >
            Built by <span className="font-medium">Shimizu Technology</span>
          </a>
          <span aria-hidden="true">·</span>
          <a href="/privacy" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:text-gray-900 transition-colors duration-200">
            Privacy
          </a>
          <span aria-hidden="true">·</span>
          <a href="/terms" className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center hover:text-gray-900 transition-colors duration-200">
            Terms
          </a>
        </div>
      </footer>
      )}
      </div>
    </ErrorBoundary>
  );
}

export const appRoutes = createRoutesFromElements(
  <Route element={<AppLayout />}>
    <Route path="/" element={<RootRoute />} />
    <Route path="/platform" element={<PlatformHomeRoute />} />
    <Route path="/about" element={<PlatformHomeRoute />} />
    <Route
      path="/privacy"
      element={
        <DeferredPlatformPage><LazyPrivacyPolicyPage /></DeferredPlatformPage>
      }
    />
    <Route
      path="/terms"
      element={
        <DeferredPlatformPage><LazyTermsOfServicePage /></DeferredPlatformPage>
      }
    />
    <Route
      path="/contact"
      element={
        <DeferredPlatformPage><LazyContactPage /></DeferredPlatformPage>
      }
    />

    <Route path="/sponsor-portal" element={<DeferredPublicPage><SponsorPortalPage /></DeferredPublicPage>} />
    <Route path="/sponsor-portal/login" element={<DeferredPublicPage><SponsorPortalPage /></DeferredPublicPage>} />

    <Route path="/admin/*" element={<AdminBoundaryRoute />} />

    <Route path="/payment/success" element={<PublicPageSuspense><PaymentSuccessPage /></PublicPageSuspense>} />
    <Route path="/payment/cancel" element={<PublicPageSuspense><PaymentCancelPage /></PublicPageSuspense>} />

    <Route path="/pay/:token" element={<DeferredPublicPage><PaymentLinkPage /></DeferredPublicPage>} />
    <Route path="/pay/:token/success" element={<PublicPageSuspense><PaymentSuccessPage /></PublicPageSuspense>} />

    <Route path="/score" element={<GolferAuthProvider><PublicPageSuspense><GolferLoginPage /></PublicPageSuspense></GolferAuthProvider>} />
    <Route path="/score/verify" element={<GolferAuthProvider><PublicPageSuspense><GolferVerifyPage /></PublicPageSuspense></GolferAuthProvider>} />
    <Route path="/golfer/dashboard" element={<GolferAuthProvider><PublicPageSuspense><GolferDashboardPage /></PublicPageSuspense></GolferAuthProvider>} />
    <Route path="/golfer/scorecard" element={<GolferAuthProvider><PublicPageSuspense><ScorecardPage /></PublicPageSuspense></GolferAuthProvider>} />

    <Route path="/:orgSlug/tournaments/:tournamentSlug/sponsor" element={<DeferredPublicPage><SponsorCheckoutPage /></DeferredPublicPage>} />
    <Route path="/:orgSlug/sponsor" element={<DeferredPublicPage><SponsorCheckoutPage /></DeferredPublicPage>} />
    <Route path="/:orgSlug/tournaments/:tournamentSlug/donate" element={<DeferredPublicPage><DonationsPage /></DeferredPublicPage>} />
    <Route path="/:orgSlug/donate" element={<DeferredPublicPage><DonationsPage /></DeferredPublicPage>} />

    <Route path="/:tournamentSlug" element={<TenantPublicWrapper><OrgTournamentPage /></TenantPublicWrapper>} />
    <Route path="/:tournamentSlug/register" element={<DeferredPublicPage><OrgRegistrationPage /></DeferredPublicPage>} />
    <Route path="/:tournamentSlug/success" element={<DeferredPublicPage><OrgRegistrationSuccessPage /></DeferredPublicPage>} />
    <Route
      path="/:tournamentSlug/leaderboard"
      element={
        <TenantPublicWrapper>
          <Suspense fallback={<div className="min-h-screen bg-neutral-50" />}>
            <LazyLeaderboardPage />
          </Suspense>
        </TenantPublicWrapper>
      }
    />
    <Route path="/:tournamentSlug/raffle" element={<DeferredPublicPage><RaffleBoardPage /></DeferredPublicPage>} />

    <Route path="*" element={<Navigate to="/" replace />} />
  </Route>
);
