import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import '../src/components/themes/line/fonts.css';
import '../src/components/themes/line/line.css';
import '../src/components/themes/sites/siteFonts.css';
import '../src/components/themes/sites/covers.css';
import '../src/components/themes/sites/site.css';
import '../src/index.css';
import { appRoutes } from '../src/appRoutes';
import { buildScene, showsSample, STATES, TENANTS, type Scene, type State } from './fixtures';
import { installShim } from './shim';
import { PreviewIndex } from './PreviewIndex';
import './preview.css';

type PreviewRouter = ReturnType<typeof createBrowserRouter>;

function PreviewNote({ router, scene }: { router: PreviewRouter; scene: Scene }) {
  const [path, setPath] = useState(router.state.location.pathname);
  useEffect(() => router.subscribe((state) => setPath(state.location.pathname)), [router]);
  return <p className="pv-note"><a href="/">All previews</a><span>{showsSample(scene, path) ? 'Preview with sample data. Nothing here is a real event, price or name.' : 'Preview. The facts come from the public site.'}</span></p>;
}

const root = createRoot(document.getElementById('root')!);
const [, area, tenantKey, stateKey] = window.location.pathname.split('/');

if (area === 's') {
  const tenant = TENANTS.find((item) => item.key === tenantKey);
  const state = STATES.find((item) => item === stateKey) as State | undefined;
  if (tenant && state) {
    const scene = buildScene(tenant, state);
    installShim(scene);
    try { window.localStorage.removeItem('organization-storage'); } catch { /* storage is blocked, so there is nothing to clear */ }
    const router = createBrowserRouter(appRoutes, { basename: `/s/${tenant.key}/${state}` });
    root.render(
      <StrictMode>
        <RouterProvider router={router} />
        <PreviewNote router={router} scene={scene} />
      </StrictMode>,
    );
  } else window.location.replace('/');
} else if (area === '' || area === 'index.html') {
  root.render(<PreviewIndex />);
} else {
  installShim(null);
  root.render(<StrictMode><RouterProvider router={createBrowserRouter(appRoutes)} /></StrictMode>);
}
