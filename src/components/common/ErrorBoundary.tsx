import React from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';
import { createClientLogger } from '../../utils/logger';

const log = createClientLogger('error-boundary');

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'An unexpected rendering error occurred.' };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    log.error('React render error caught', {
      message: error?.message,
      componentStack: info?.componentStack?.trim().slice(0, 200),
    });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh bg-[#FBFDD8] text-[#1B2D5B] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#324E90]/20 rounded-2xl p-8 text-center shadow-sm">
            <div className="w-12 h-12 rounded-xl bg-[#FBFDD8] border border-[#324E90]/20 flex items-center justify-center mx-auto mb-5">
              <ShieldAlert className="w-6 h-6 text-[#324E90]" />
            </div>
            <h1 className="text-xl font-semibold text-[#1B2D5B] mb-2">Something interrupted SHAREX</h1>
            <p className="text-sm text-[#4A628A] mb-6 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#324E90] text-[#FBFDD8] font-semibold text-sm hover:bg-[#263D73] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Reload SHAREX
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
