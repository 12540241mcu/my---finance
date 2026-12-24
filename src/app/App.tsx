import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AppProviders } from '@/app/providers';
import { AppRouter } from '@/app/router';

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('WealthNote 執行期錯誤:', error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-6 py-12">
          <div className="wn-card space-y-3 rounded-2xl p-6">
            <h1 className="text-base font-bold text-neutral-950 dark:text-white">
              頁面載入發生錯誤
            </h1>
            <p className="text-xs leading-relaxed text-rose-600 dark:text-rose-400">
              {this.state.error.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-neutral-950 px-4 py-2 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950"
            >
              重新載入
            </button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export function App() {
  return (
    <AppErrorBoundary>
      <AppProviders>
        <AppRouter />
      </AppProviders>
    </AppErrorBoundary>
  );
}
