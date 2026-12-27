import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[SafeChat] Unhandled UI error:', error.message, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false });
  };

  private handleReload = () => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh w-full items-center justify-center bg-[#F5F6F8] p-4 text-[#1C1E21] dark:bg-[#0B0D10] dark:text-[#F0F2F5]">
          <div className="w-full max-w-sm rounded-2xl border border-[#E4E6EB] bg-white p-6 text-center shadow-lg dark:border-[#2A2E35] dark:bg-[#14171D]">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[#FEF3C7] text-[#D97706] dark:bg-[#3A280C] dark:text-[#FBBF24]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="font-display text-lg font-bold text-[#0F172A] dark:text-white">
              Something went wrong
            </h1>
            <p className="mt-1.5 text-sm text-[#64748B] dark:text-[#94A3B8]">
              SafeChat ran into an unexpected display error. Your messages and account are safe.
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={this.handleReset}
                className="min-h-[40px] rounded-xl border border-[#D8DEE8] bg-white px-4 text-sm font-semibold text-[#0F172A] hover:bg-[#F8FAFC] dark:border-[#2A2E35] dark:bg-[#1C1F26] dark:text-white dark:hover:bg-[#252A34]"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={this.handleReload}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[var(--sc-accent)] px-4 text-sm font-semibold text-white hover:bg-[var(--sc-accent-hover)]"
              >
                <RefreshCw className="h-4 w-4" />
                Reload
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
