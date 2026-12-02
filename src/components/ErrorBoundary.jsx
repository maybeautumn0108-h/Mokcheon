import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || '알 수 없는 화면 오류가 발생했습니다.',
    };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info?.componentStack);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleResetAndReload = () => {
    try {
      localStorage.removeItem('age_of_sail_state_v1');
    } catch {
      // Ignore storage access errors
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-dvh bg-slate-950 text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-rose-500/50 bg-slate-900 p-6 shadow-2xl space-y-4 text-center">
          <div className="mx-auto w-12 h-12 rounded-2xl border border-rose-400/50 bg-rose-500/20 flex items-center justify-center text-rose-300">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-black text-white">화면 표시 중 오류가 발생했습니다</h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              일시적인 네트워크 지연이나 구버전 캐시 충돌일 수 있습니다. 새로고침하면 대부분 즉시
              복구됩니다.
            </p>
          </div>
          {this.state.errorMessage && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/90 px-3 py-2 text-[11px] font-mono text-rose-300 break-words">
              {this.state.errorMessage}
            </div>
          )}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              onClick={this.handleReload}
              className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 py-2.5 text-sm font-black text-slate-950 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              화면 새로고침
            </button>
            <button
              type="button"
              onClick={this.handleResetAndReload}
              className="w-full rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 py-2 text-xs font-bold text-slate-300 cursor-pointer"
            >
              로컬 저장 초기화 후 다시 시작
            </button>
          </div>
        </div>
      </div>
    );
  }
}
