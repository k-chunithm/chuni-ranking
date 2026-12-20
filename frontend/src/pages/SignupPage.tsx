import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Globe, Lock, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function SignupPage() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirectTo = searchParams.get('redirect') || '/mypage';

  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isPublic, setIsPublic] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.register({
        username,
        password,
        displayName: displayName.trim() || undefined,
        isPublic,
      });
      setSession(res.token, res.user);
      navigate(redirectTo.startsWith('/') ? redirectTo : '/mypage', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'アカウント作成に失敗しました');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-md py-6">
      <div className="rounded-2xl border border-slate-800 bg-slate-900/95 p-6 shadow-xl sm:p-8">
        <div className="mb-6">
          <h1 className="text-2xl font-black text-white">アカウント新規作成</h1>
          <p className="mt-1 text-sm text-slate-400">
            メールアドレス不要・ユーザーIDとパスワードだけで今すぐ利用開始できます。
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 rounded-xl border border-rose-500/40 bg-rose-950/50 p-3.5 text-sm text-rose-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="signup-username" className="mb-1.5 block text-sm font-bold text-slate-200">
              ユーザーID <span className="text-xs font-normal text-slate-400">（半角英数字・_ 3〜20文字）</span>
            </label>
            <input
              id="signup-username"
              name="username"
              type="text"
              autoComplete="username"
              spellCheck={false}
              autoCorrect="off"
              autoCapitalize="none"
              pattern="^[a-zA-Z0-9_]{3,20}$"
              enterKeyHint="next"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="例: k_chunithm"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">
              公開時のプロフィールURL（/users/ユーザーID）にも使用されます。
            </p>
          </div>

          <div>
            <label htmlFor="display-name" className="mb-1.5 block text-sm font-bold text-slate-200">
              表示名 <span className="text-xs font-normal text-slate-400">（任意・後から変更可）</span>
            </label>
            <input
              id="display-name"
              name="display-name"
              type="text"
              autoComplete="nickname"
              maxLength={30}
              enterKeyHint="next"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例: けー"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="new-password" className="mb-1.5 block text-sm font-bold text-slate-200">
              パスワード <span className="text-xs font-normal text-slate-400">（8文字以上）</span>
            </label>
            <div className="relative">
              <input
                id="new-password"
                name="new-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={8}
                maxLength={72}
                enterKeyHint="done"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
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
            <p className="mt-1 text-xs text-amber-300/80">
              ※メールアドレスを登録しないため、パスワードはブラウザのパスワード保存機能等で必ず控えてください。
            </p>
          </div>

          <fieldset className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <legend className="px-1 text-xs font-bold text-slate-300">
              ランキング状況の公開設定（後からいつでも変更可）
            </legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`flex items-center gap-2 rounded-lg border p-2.5 text-left text-xs transition ${
                  isPublic
                    ? 'border-sky-500 bg-sky-500/15 text-white'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
                }`}
              >
                <Globe className="h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
                <div>
                  <div className="font-bold">公開</div>
                  <div className="text-[11px] opacity-80">他プレイヤーも閲覧可</div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`flex items-center gap-2 rounded-lg border p-2.5 text-left text-xs transition ${
                  !isPublic
                    ? 'border-amber-500 bg-amber-500/15 text-white'
                    : 'border-slate-800 bg-slate-900 text-slate-400'
                }`}
              >
                <Lock className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <div>
                  <div className="font-bold">非公開</div>
                  <div className="text-[11px] opacity-80">自分のみ閲覧可</div>
                </div>
              </button>
            </div>
          </fieldset>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-4 py-3 text-sm font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? '作成中...' : 'アカウントを作成'}</span>
          </button>
        </form>

        <div className="mt-6 border-t border-slate-800 pt-5 text-center text-sm text-slate-400">
          すでにアカウントをお持ちの方は{' '}
          <Link
            to={`/login${redirectTo !== '/mypage' ? `?redirect=${encodeURIComponent(redirectTo)}` : ''}`}
            className="font-bold text-sky-400 hover:text-sky-300"
          >
            ログイン
          </Link>
        </div>
      </div>
    </div>
  );
}
