import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import '../src/components/themes/line/fonts.css';
import '../src/components/themes/line/line.css';
import '../src/components/themes/sites/siteFonts.css';
import '../src/components/themes/sites/covers.css';
import '../src/components/themes/sites/site.css';
import '../src/index.css';
import { appRoutes } from '../src/appRoutes';
import { buildScene, STATES, TENANTS, type State } from './fixtures';
import { installShim } from './shim';
import { PreviewIndex } from './PreviewIndex';
import { DirectionDay, DirectionRouting } from './Directions';
import './preview.css';

const root = createRoot(document.getElementById('root')!);
const [, area, tenantKey, stateKey] = window.location.pathname.split('/');

if (area === 's') {
  const tenant = TENANTS.find((item) => item.key === tenantKey);
  const state = STATES.find((item) => item === stateKey) as State | undefined;
  if (tenant && state) {
    const scene = buildScene(tenant, state);
    installShim(scene);
    window.localStorage.removeItem('organization-storage');
    const router = createBrowserRouter(appRoutes, { basename: `/s/${tenant.key}/${state}` });
    root.render(
      <StrictMode>
        <RouterProvider router={router} />
        <p className="pv-note"><a href="/">All previews</a><span>{scene.sample ? 'Preview with sample data. Nothing here is a real event, price or name.' : 'Preview. Shows only what the public site already says.'}</span></p>
      </StrictMode>,
    );
  } else window.location.replace('/');
} else if (area === '' || area === 'index.html') {
  root.render(<PreviewIndex />);
} else if (area === 'direction-b' || area === 'direction-c') {
  installShim(null);
  root.render(area === 'direction-b' ? <DirectionDay /> : <DirectionRouting />);
} else {
  installShim(null);
  root.render(<StrictMode><RouterProvider router={createBrowserRouter(appRoutes)} /></StrictMode>);
}
