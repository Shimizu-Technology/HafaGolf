import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary, PageChunkLoadError } from './components/ErrorBoundary';
import { initializeMonitoring } from './monitoring';
import { isPlatformHomeUrl } from './utils/adminHost';
// Keep the theme rules before Tailwind utilities, even when the router loads later.
import './components/themes/crest/crest.css';
import './index.css';

void initializeMonitoring();

const { hostname, pathname, search } = window.location;
const platformHome = isPlatformHomeUrl(hostname, pathname, search);

// The marketing home has no router or tenant providers to initialize.
const Page = lazy(async () => {
  try {
    if (platformHome) {
      const { PlatformHomeEntry } = await import('./components/platform/PlatformHomeEntry');
      return { default: PlatformHomeEntry };
    }
    const { ServiceCheck } = await import('./ServiceCheck');
    return { default: ServiceCheck };
  } catch (cause) {
    throw new PageChunkLoadError(cause);
  }
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense fallback={platformHome ? (
        <div className="min-h-screen bg-[#faf8f3] p-6 text-[#142d25]">
          <p role="status">Loading HafaGolf…</p>
        </div>
      ) : null}>
        <Page />
      </Suspense>
    </ErrorBoundary>
  </StrictMode>
);
