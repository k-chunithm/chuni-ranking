import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock, Trophy } from 'lucide-react';
import {
  api,
  setStoredSiteAccessToken,
  SITE_GATE_LOCKED_EVENT,
} from '../lib/api';

export function SiteAccessGate({ children }: { children: React.ReactNode }) {
  const [checking, setChecking] = useState(true);
  const [unlocked, setUnlocked] = useState(false);

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getSiteGateStatus()
      .then((res) => {
        if (!active) return;
        if (res.siteAccessToken) {
          setStoredSiteAccessToken(res.siteAccessToken);
        }
        setUnlocked(!res.required || res.unlocked);
      })
      .catch(() => {
        if (!active) return;
        // 通信一時失敗時はロック画面を出さず後続APIレスポンスに委ねる
        setUnlocked(true);
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    const handleGateLocked = () => {
      setUnlocked(false);
      setChecking(false);
    };
    window.addEventListener(SITE_GATE_LOCKED_EVENT, handleGateLocked);
    return () => {
      active = false;
      window.removeEventListener(SITE_GATE_LOCKED_EVENT, handleGateLocked);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.unlockSiteGate(password);
      if (res.siteAccessToken) {
        setStoredSiteAccessToken(res.siteAccessToken);
      }
      setPassword('');
      setUnlocked(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'アクセスパスワードが正しくありません');
    } finally {
      setSubmitting(false);
    }
  };

  if (checking) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-400"
      >
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-sky-400" aria-hidden="true" />
          <span>読み込み中...</span>
        </div>
      </div>
    );
  }

  if (unlocked) {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-950 px-4 py-12 text-slate-100">
      <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-2xl sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-indigo-600 text-slate-950 shadow-lg shadow-sky-500/20">
            <Trophy className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="mt-3 text-lg font-black tracking-wide text-white">
            CHUNI <span className="text-sky-400">RANK</span> TRACKER
          </div>
          <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-bold text-amber-300">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>限定公開中</span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-400">
            このサイトは招待されたメンバー限定で公開されています。管理者から共有されたアクセスパスワードを入力してください。
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-xl border border-rose-500/40 bg-rose-950/50 p-3.5 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="site-access-password"
              className="mb-1.5 block text-xs font-bold text-slate-300"
            >
              サイトアクセスパスワード
            </label>
            <div className="relative">
              <input
                id="site-access-password"
                name="site-access-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="off"
                enterKeyHint="done"
                autoFocus
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="パスワードを入力"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-3.5 pr-11 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'パスワードを隠す' : 'パスワードを表示する'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-white"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || !password.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? '確認中...' : 'サイトに入る'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
