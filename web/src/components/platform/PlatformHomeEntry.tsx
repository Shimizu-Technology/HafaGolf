import { lazy, Suspense } from 'react';
import { ErrorBoundary } from '../ErrorBoundary';
import { PlatformHomePage } from '../../pages/PlatformHomePage';

const Analytics = lazy(async () => {
  const [{ PostHogProvider, PostHogPageView }, { BrowserRouter }] = await Promise.all([
    import('../../providers/PostHogProvider'),
    import('react-router-dom'),
  ]);
  return {
    default: () => (
      <PostHogProvider>
        <BrowserRouter><PostHogPageView /></BrowserRouter>
      </PostHogProvider>
    ),
  };
});

export function PlatformHomeEntry() {
  const analyticsKey = import.meta.env.VITE_PUBLIC_POSTHOG_KEY;
  return (
    <>
      <PlatformHomePage />
      {analyticsKey && analyticsKey !== 'YOUR_POSTHOG_KEY' && (
        <ErrorBoundary fallback={<></>}>
          <Suspense fallback={null}><Analytics /></Suspense>
        </ErrorBoundary>
      )}
    </>
  );
}
