import type { ReactNode } from 'react';
import { AlertCircle } from 'lucide-react';

export function LineLoading({ label }: { label: string }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <div className="text-center" role="status">
        <div aria-hidden="true" className="animate-spin rounded-full h-10 w-10 border-2 border-brand-600/20 border-t-brand-600 mx-auto" />
        <p className="mt-5 text-sm text-neutral-500 tracking-wide uppercase">{label}</p>
      </div>
    </div>
  );
}

export function LineUnavailable({ title, message, children }: { title: string; message: string; children: ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-white">
      <div className="text-center max-w-md px-6">
        <AlertCircle className="w-12 h-12 text-neutral-300 mx-auto mb-6" strokeWidth={1.5} aria-hidden="true" />
        <h1 className="text-2xl font-semibold text-neutral-900 tracking-tight">{title}</h1>
        <p className="mt-3 text-neutral-500 leading-relaxed">{message}</p>
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}
