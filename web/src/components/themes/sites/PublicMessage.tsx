import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import './site.css';

/** Loading, missing and error screens, in the site's own color. */
export function PublicMessage({ title, children, action, loading = false }: {
  title: string;
  children?: ReactNode;
  action?: { label: string; to: string };
  loading?: boolean;
}) {
  return (
    <main className="st-message" data-loading={loading || undefined}>
      <div role={loading ? 'status' : undefined}>
        <span className="st-message-flag" aria-hidden="true" />
        {loading ? <p>{title}</p> : <h1>{title}</h1>}
        {children && <p>{children}</p>}
        {action && (
          <Link to={action.to}>
            {action.label}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        )}
      </div>
    </main>
  );
}
