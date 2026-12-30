import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initializeMonitoring } from './monitoring';
import { isPlatformHomeUrl } from './utils/adminHost';
import { lazyPage } from './utils/pageFiles';
// Match LinePrimitives' stylesheet order ahead of Tailwind without loading tenant code.
import './components/themes/line/fonts.css';
import './components/themes/line/line.css';
import './components/themes/sites/siteFonts.css';
import './components/themes/sites/covers.css';
import './components/themes/sites/site.css';
import './index.css';

void initializeMonitoring();

const { hostname, pathname, search } = window.location;
const platformHome = isPlatformHomeUrl(hostname, pathname, search);

// The marketing home has no router or tenant providers to initialize.
const Page = lazyPage('site', async () => {
  if (platformHome) {
    const { PlatformHomeEntry } = await import('./components/platform/PlatformHomeEntry');
    return { default: PlatformHomeEntry };
  }
  const { ServiceCheck } = await import('./ServiceCheck');
  return { default: ServiceCheck };
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <Suspense fallback={platformHome ? (
        <div className="min-h-screen bg-[#085d8d] p-6 text-white">
          <p role="status">Loading HafaGolf…</p>
        </div>
      ) : null}>
        <Page />
      </Suspense>
    </ErrorBoundary>
  </StrictMode>
);
