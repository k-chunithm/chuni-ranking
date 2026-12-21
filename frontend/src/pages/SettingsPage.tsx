import React, { useEffect, useId, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Save,
  ShieldCheck,
  Trash2,
  Unlink,
} from 'lucide-react';
import { api, setStoredSiteAccessToken } from '../lib/api';
import { useAuth } from '../context/AuthContext';

export function SettingsPage() {
  const { user, loading: authLoading, refreshUser, logout } = useAuth();
  const navigate = useNavigate();

  const [displayName, setDisplayName] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const [deletePassword, setDeletePassword] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);
  const deleteDialogRef = useRef<HTMLDialogElement>(null);
  const deleteTitleId = useId();

  // 管理者専用: サイト全体アクセスパスワード管理ステート
  const [gateLoading, setGateLoading] = useState(false);
  const [gateEnabled, setGateEnabled] = useState(false);
  const [gateHasSavedPw, setGateHasSavedPw] = useState(false);
  const [gateUpdatedAt, setGateUpdatedAt] = useState<string | null>(null);
  const [sitePasswordInput, setSitePasswordInput] = useState('');
  const [showSitePassword, setShowSitePassword] = useState(false);
  const [savingGate, setSavingGate] = useState(false);

  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setIsPublic(user.isPublic);
      if (user.isAdmin) {
        setGateLoading(true);
        api
          .getSiteGateAdminConfig()
          .then((cfg) => {
            setGateEnabled(cfg.enabled);
            setGateHasSavedPw(cfg.hasSavedPassword);
            setGateUpdatedAt(cfg.updatedAt);
          })
          .catch(() => {
            // 読み込み失敗時は無視
          })
          .finally(() => setGateLoading(false));
      }
    }
  }, [user]);

  if (authLoading) {
    return <div className="py-16 text-center text-sm text-slate-400">読み込み中...</div>;
  }
  if (!user) {
    return <Navigate to="/login?redirect=/settings" replace />;
  }

  const handleSaveSiteGate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGate(true);
    setMessage(null);
    try {
      const res = await api.updateSiteGateAdminConfig({
        enabled: true,
        password: sitePasswordInput,
      });
      setStoredSiteAccessToken(res.siteAccessToken);
      setGateEnabled(res.enabled);
      setGateHasSavedPw(res.hasSavedPassword);
      setGateUpdatedAt(res.updatedAt);
      setSitePasswordInput('');
      setMessage({
        type: 'ok',
        text: 'サイトアクセスパスワードを更新しました（古いパスワードで入室していた端末は再入力が必要になります）。',
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'サイトパスワードの更新に失敗しました',
      });
    } finally {
      setSavingGate(false);
    }
  };

  const handleDisableSiteGate = async () => {
    setSavingGate(true);
    setMessage(null);
    try {
      const res = await api.updateSiteGateAdminConfig({ enabled: false });
      setStoredSiteAccessToken(null);
      setGateEnabled(res.enabled);
      setGateHasSavedPw(res.hasSavedPassword);
      setGateUpdatedAt(res.updatedAt);
      setMessage({
        type: 'ok',
        text: 'サイトのアクセスパスワード制限を解除しました（誰でもアクセス可能な状態です）。',
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '制限解除に失敗しました',
      });
    } finally {
      setSavingGate(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setMessage(null);
    try {
      await api.updateSettings({ displayName, isPublic });
      await refreshUser();
      setMessage({ type: 'ok', text: 'プロフィール・公開設定を保存しました。' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '設定の保存に失敗しました',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    setMessage(null);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setMessage({ type: 'ok', text: 'パスワードを変更しました。' });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'パスワード変更に失敗しました',
      });
    } finally {
      setSavingPw(false);
    }
  };

  const handleResetBinding = async () => {
    setMessage(null);
    try {
      await api.resetBinding();
      await refreshUser();
      setMessage({
        type: 'ok',
        text: 'プレイヤー名紐付け保護をリセットしました。次回取り込み時に新しいAimeと紐付けられます。',
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'リセットに失敗しました',
      });
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeletingAccount(true);
    setMessage(null);
    try {
      await api.deleteAccount(deletePassword);
      deleteDialogRef.current?.close();
      logout();
      navigate('/', { replace: true });
    } catch (err) {
      setMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'アカウント削除に失敗しました',
      });
      deleteDialogRef.current?.close();
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="text-2xl font-black text-white sm:text-3xl">アカウント設定</h1>
        <p className="mt-1 text-sm text-slate-400">
          ユーザーID: <b className="text-slate-200">@{user.username}</b>
        </p>
      </div>

      {message && (
        <div
          role="status"
          className={`rounded-xl border p-4 text-sm ${
            message.type === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/40 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/50 text-rose-200'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* 管理者専用: サイト全体アクセスパスワード（友達限定公開）設定 */}
      {user.isAdmin && (
        <form
          onSubmit={handleSaveSiteGate}
          className="rounded-2xl border border-sky-500/40 bg-gradient-to-br from-sky-950/30 to-slate-900/95 p-6 space-y-4 shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-black text-white">
              <ShieldCheck className="h-5 w-5 text-sky-400" aria-hidden="true" />
              <span>サイトアクセス制限（友達限定パスワード）</span>
            </h2>
            {gateLoading ? (
              <span className="text-xs text-slate-400">状態確認中...</span>
            ) : gateEnabled ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-0.5 text-xs font-bold text-emerald-300">
                <Lock className="h-3 w-3" aria-hidden="true" /> パスワード制限：有効
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800 px-3 py-0.5 text-xs font-bold text-slate-300">
                <Globe className="h-3 w-3" aria-hidden="true" /> パスワード制限：無効（一般公開）
              </span>
            )}
          </div>

          <p className="text-xs leading-relaxed text-slate-300">
            設定すると、サイトを開く全員にアクセスパスワード（合言葉）の入力を求めます。パスワードを変更すると、古いパスワードで入室済みのブラウザも即座に再入力が必要になります。
          </p>

          {gateUpdatedAt && (
            <div className="text-xs text-slate-400">
              最終更新: {new Date(gateUpdatedAt).toLocaleString('ja-JP')}
            </div>
          )}

          <div>
            <label
              htmlFor="admin-site-password"
              className="mb-1.5 block text-xs font-bold text-slate-200"
            >
              {gateEnabled
                ? '新しいサイトアクセスパスワード（4文字以上）'
                : '設定するサイトアクセスパスワード（4文字以上）'}
            </label>
            <div className="relative">
              <input
                id="admin-site-password"
                name="site-access-new-password"
                type={showSitePassword ? 'text' : 'password'}
                autoComplete="off"
                minLength={4}
                maxLength={72}
                value={sitePasswordInput}
                onChange={(e) => setSitePasswordInput(e.target.value)}
                placeholder={
                  gateHasSavedPw && !gateEnabled
                    ? '空欄のまま有効化すると前回のパスワードを再利用します'
                    : '友達に共有する合言葉・パスワードを入力'
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-3.5 pr-11 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowSitePassword((v) => !v)}
                aria-label={showSitePassword ? 'パスワードを隠す' : 'パスワードを表示する'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-white"
              >
                {showSitePassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={
                savingGate ||
                (gateEnabled && !sitePasswordInput.trim()) ||
                (!gateEnabled && !gateHasSavedPw && !sitePasswordInput.trim())
              }
              className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
            >
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>
                {savingGate
                  ? '更新中...'
                  : gateEnabled
                    ? 'パスワードを変更する'
                    : 'パスワード制限を有効にする'}
              </span>
            </button>

            {gateEnabled && (
              <button
                type="button"
                disabled={savingGate}
                onClick={handleDisableSiteGate}
                className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:bg-slate-700 disabled:opacity-50"
              >
                制限を一時解除する（一般公開）
              </button>
            )}
          </div>
        </form>
      )}

      {/* 表示名 & 公開/非公開設定 */}
      <form
        onSubmit={handleSaveProfile}
        className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 space-y-5"
      >
        <h2 className="text-base font-black text-white">表示名と公開設定</h2>

        <div>
          <label htmlFor="settings-display-name" className="mb-1.5 block text-sm font-bold text-slate-200">
            表示名
          </label>
          <input
            id="settings-display-name"
            name="displayName"
            type="text"
            required
            maxLength={30}
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-bold text-slate-200">ランキング状況の公開範囲</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setIsPublic(true)}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                isPublic
                  ? 'border-sky-500 bg-sky-500/15 text-white'
                  : 'border-slate-800 bg-slate-950 text-slate-400'
              }`}
            >
              <Globe className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" aria-hidden="true" />
              <div>
                <div className="text-sm font-bold">公開（他プレイヤーも閲覧可）</div>
                <div className="mt-0.5 text-xs opacity-80">
                  プレイヤー一覧にランキング統計が掲載され、/users/{user.username} で共有できます。
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setIsPublic(false)}
              className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                !isPublic
                  ? 'border-amber-500 bg-amber-500/15 text-white'
                  : 'border-slate-800 bg-slate-950 text-slate-400'
              }`}
            >
              <Lock className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <div className="text-sm font-bold">非公開（自分のみ閲覧可）</div>
                <div className="mt-0.5 text-xs opacity-80">
                  一覧には鍵マーク付きで名前のみ表示され（TOP100や平均順位などはすべて非公開）、詳細ページへのアクセスは遮断されます。
                </div>
              </div>
            </button>
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={savingProfile}
          className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          <span>{savingProfile ? '保存中...' : '設定を保存'}</span>
        </button>
      </form>

      {/* パスワード変更 */}
      <form
        onSubmit={handleSavePassword}
        className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 space-y-4"
      >
        <h2 className="flex items-center gap-2 text-base font-black text-white">
          <KeyRound className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <span>パスワード変更</span>
        </h2>

        <input
          type="text"
          name="username"
          autoComplete="username"
          value={user.username}
          readOnly
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />

        <div>
          <label htmlFor="settings-cur-pw" className="mb-1 block text-xs font-bold text-slate-300">
            現在のパスワード
          </label>
          <input
            id="settings-cur-pw"
            name="current-password"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="settings-new-pw" className="mb-1 block text-xs font-bold text-slate-300">
            新しいパスワード（8文字以上）
          </label>
          <input
            id="settings-new-pw"
            name="new-password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            maxLength={72}
            required
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white focus:border-sky-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={savingPw}
          className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-slate-700 disabled:opacity-50"
        >
          {savingPw ? '変更中...' : 'パスワードを更新'}
        </button>
      </form>

      {/* Aime紐付けリセット & アカウント削除 */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-5">
          <div>
            <h2 className="text-sm font-bold text-white">Aime プレイヤー紐付け保護のリセット</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              CHUNITHM上でプレイヤー名を変更した際などに、誤上書き防止ロックを解除します。
            </p>
          </div>
          <button
            type="button"
            onClick={handleResetBinding}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
          >
            <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
            <span>紐付けを解除</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-rose-400">アカウントと全データの削除（退会）</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              保存されたすべてのランキング履歴とアカウント情報を完全に削除します。この操作は取り消せません。
            </p>
          </div>
          <button
            type="button"
            onClick={() => deleteDialogRef.current?.showModal()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2 text-xs font-bold text-rose-300 hover:bg-rose-900/60"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>アカウント削除</span>
          </button>
        </div>
      </section>

      {/* アカウント削除確認 <dialog> */}
      <dialog
        ref={deleteDialogRef}
        aria-labelledby={deleteTitleId}
        className="m-auto w-full max-w-md rounded-2xl border border-slate-700 bg-slate-900 p-6 text-slate-100 shadow-2xl"
      >
        <h1 id={deleteTitleId} className="text-lg font-black text-rose-400">
          アカウントを完全に削除しますか？
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-slate-300">
          過去のランキング推移・スナップショット履歴を含むすべてのデータがデータベースから削除されます。続行するにはパスワードを入力してください。
        </p>

        <form onSubmit={handleDeleteAccount} className="mt-4 space-y-4">
          <div>
            <label htmlFor="delete-confirm-pw" className="mb-1 block text-xs font-bold text-slate-300">
              確認用パスワード
            </label>
            <input
              id="delete-confirm-pw"
              type="password"
              autoComplete="current-password"
              required
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm text-white"
            />
          </div>

          <div className="flex justify-end gap-2.5">
            <button
              type="button"
              autoFocus
              onClick={() => deleteDialogRef.current?.close()}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 hover:bg-slate-700"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={deletingAccount}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {deletingAccount ? '削除中...' : '完全に削除する'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
