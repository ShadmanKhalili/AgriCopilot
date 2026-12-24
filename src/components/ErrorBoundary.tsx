import { isChunkLoadError, isNewVersionLive } from '../utils/appUpdate';
import { pageLang } from '../utils/authErrors';
import * as React from 'react';
import { AlertTriangle, RefreshCcw, Home } from 'lucide-react';
import type { Language } from '../utils/translations';

interface Props {
  children: React.ReactNode;
  /**
   * 'full' (default) replaces the whole application with the reload screen.
   * 'compact' keeps the app shell alive and only replaces the failed tool,
   * so one broken tab cannot take down the farmer's unsaved work.
   */
  variant?: 'full' | 'compact';
  /** Language for the compact fallback (Bengali primary, English secondary). */
  lang?: Language;
  /** Action for the compact fallback's "go home" button. */
  onGoHome?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  state: State = {
    hasError: false,
    error: null,
  };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    // The whole app could not start because its files were replaced by a newer
    // version: load that one. Never for a single tool (a reload would throw away a
    // photo or a half-written request in another tab; UpdatePrompt offers it
    // instead), and never when the phone is only offline.
    if (this.props.variant === 'compact' || !isChunkLoadError(error) || typeof window === 'undefined') return;
    void isNewVersionLive().then((live) => {
      if (!live) return;
      try {
        const key = 'app_chunk_auto_reload';
        if (Date.now() - Number(sessionStorage.getItem(key) || 0) < 15_000) return;
        sessionStorage.setItem(key, String(Date.now()));
      } catch {
        return; // without a memory of the last reload it could go round and round
      }
      window.location.reload();
    });
  }

  private handleReset = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  /** Retry the failed subtree in place - no full page reload on a slow link. */
  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    this.props.onGoHome?.();
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.variant === 'compact') {
        return this.renderCompactFallback();
      }

      const bn = (this.props.lang ?? pageLang()) === 'bn';
      return (
        <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-3xl shadow-xl border border-red-100 p-6 text-center">
            <div className="bg-red-100 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="w-8 h-8 text-red-700" aria-hidden="true" />
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-2">{bn ? 'অ্যাপটি খোলা যায়নি' : 'The app could not open'}</h2>
            <p className="text-base text-gray-800 mb-6 leading-relaxed">
              {bn ? 'ইন্টারনেট আছে কি না দেখুন, তারপর আবার খুলুন। আপনার খাতার তথ্য হারায়নি।' : 'Check your internet, then open it again. Your saved records are not lost.'}
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="w-full min-h-[56px] bg-emerald-700 text-white text-lg font-bold rounded-2xl hover:bg-emerald-800 flex items-center justify-center gap-2"
            >
              <RefreshCcw className="w-5 h-5" aria-hidden="true" />
              <span>{bn ? 'আবার খুলুন' : 'Open again'}</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }

  /**
   * Scoped fallback for a single tool/tab. The rest of the app (offline
   * banner, navigation, unsaved chat) stays alive, so a broken tab is a
   * recoverable annoyance instead of a full application wipe.
   */
  private renderCompactFallback() {
    const isBn = (this.props.lang ?? pageLang()) === 'bn';
    // The screen's file was not on the phone and could not be fetched.
    const notLoaded = isChunkLoadError(this.state.error);

    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center" role="alert">
        <div className="bg-red-100 w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4">
          <AlertTriangle className="w-7 h-7 text-red-700" aria-hidden="true" />
        </div>
        <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">
          {notLoaded
            ? isBn ? 'এই পাতাটি আনা যায়নি' : 'This screen could not be fetched'
            : isBn ? 'এই পাতায় একটি সমস্যা হয়েছে' : 'Something went wrong on this screen'}
        </h3>
        <p className="text-base text-gray-800 dark:text-stone-200 mb-6 leading-relaxed max-w-sm">
          {notLoaded
            ? isBn ? 'ইন্টারনেট আছে কি না দেখে আবার চেষ্টা করুন। বাকি অ্যাপ চলছে।' : 'Check your internet and try again. The rest of the app still works.'
            : isBn ? 'আবার চেষ্টা করুন, অথবা হোমে ফিরে যান। বাকি অ্যাপ চলছে।' : 'Try again, or go back to Home. The rest of the app still works.'}
        </p>
        <div className="flex flex-col gap-3 w-full max-w-xs">
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[56px] bg-emerald-700 text-white text-lg font-bold px-4 rounded-2xl hover:bg-emerald-800 flex items-center justify-center gap-2"
          >
            <RefreshCcw className="w-5 h-5" aria-hidden="true" />
            <span>{isBn ? 'আবার চেষ্টা করুন' : 'Try again'}</span>
          </button>
          {this.props.onGoHome && (
            <button
              type="button"
              onClick={this.handleGoHome}
              className="min-h-[56px] bg-white dark:bg-stone-800 text-gray-900 dark:text-white text-lg font-bold px-4 rounded-2xl flex items-center justify-center gap-2 border-2 border-gray-300 dark:border-stone-600"
            >
              <Home className="w-5 h-5" aria-hidden="true" />
              <span>{isBn ? 'হোমে ফিরুন' : 'Go to Home'}</span>
            </button>
          )}
        </div>
      </div>
    );
  }
}
