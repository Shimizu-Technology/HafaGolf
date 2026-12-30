import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import { captureException } from '../monitoring';
import { PageChunkLoadError, reloadPastSavedCopy } from '../utils/pageFiles';
import { Button, Card } from './ui';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  reloading: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
    reloading: false,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null, reloading: false };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
    this.setState({ error, errorInfo });
    
    captureException(error, { componentStack: errorInfo.componentStack });
  }

  private handleRetry = () => {
    if (this.state.error instanceof PageChunkLoadError) {
      this.setState({ reloading: true });
      void reloadPastSavedCopy();
      return;
    }
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  private handleGoHome = () => {
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const chunkLoadFailed = this.state.error instanceof PageChunkLoadError;

      return (
        <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
          <Card className="max-w-md w-full p-8 text-center">
            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <AlertTriangle className="w-8 h-8 text-red-600" />
            </div>
            
            <h1 className="text-2xl font-bold text-gray-900 mb-2">
              {chunkLoadFailed ? 'This page couldn’t load' : 'Something went wrong'}
            </h1>
            
            <p className="text-gray-600 mb-6">
              {chunkLoadFailed
                ? navigator.onLine
                  ? 'The site may have just been updated, or the connection dropped. Reload to get the newest version.'
                  : 'You’re offline, and this page isn’t saved on this device. Connect to the internet, then reload.'
                : "We're sorry, but something unexpected happened. Please try again or return to the home page."}
            </p>

            {process.env.NODE_ENV === 'development' && this.state.error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6 text-left">
                <p className="text-sm font-mono text-red-800 break-words">
                  {this.state.error.message}
                </p>
                {this.state.errorInfo && (
                  <details className="mt-2">
                    <summary className="text-xs text-red-600 cursor-pointer">
                      Stack trace
                    </summary>
                    <pre className="text-xs text-red-700 mt-2 overflow-auto max-h-40">
                      {this.state.errorInfo.componentStack}
                    </pre>
                  </details>
                )}
              </div>
            )}

            <div className="flex flex-col gap-3 justify-center sm:flex-row">
              <Button
                onClick={this.handleRetry}
                disabled={this.state.reloading}
                variant={chunkLoadFailed ? 'primary' : 'outline'}
                className="flex items-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                {this.state.reloading ? 'Reloading…' : chunkLoadFailed ? 'Reload page' : 'Try Again'}
              </Button>
              <Button
                onClick={this.handleGoHome}
                variant={chunkLoadFailed ? 'outline' : 'primary'}
                className="flex items-center gap-2"
              >
                <Home className="w-4 h-4" />
                Go Home
              </Button>
            </div>
          </Card>
        </div>
      );
    }

    return this.props.children;
  }
}

// Hook-based error boundary wrapper for functional components
export function withErrorBoundary<P extends object>(
  WrappedComponent: React.ComponentType<P>,
  fallback?: ReactNode
) {
  return function WithErrorBoundaryWrapper(props: P) {
    return (
      <ErrorBoundary fallback={fallback}>
        <WrappedComponent {...props} />
      </ErrorBoundary>
    );
  };
}
