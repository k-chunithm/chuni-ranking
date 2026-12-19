import { Link, NavLink, useNavigate } from 'react-router-dom';
import { BarChart3, BookOpen, History, LogOut, Settings, Trophy, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
      isActive
        ? 'bg-sky-500/15 text-sky-300'
        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <Link
          to="/"
          className="flex items-center gap-2.5 text-lg font-black tracking-tight text-white hover:opacity-90"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 text-slate-950 shadow-md shadow-sky-500/20">
            <Trophy className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
          </span>
          <span>
            CHUNI <span className="text-sky-400">RANK</span> TRACKER
          </span>
        </Link>

        <nav aria-label="メインナビゲーション" className="flex flex-wrap items-center gap-1 sm:gap-2">
          {user && (
            <NavLink to="/mypage" className={navClass}>
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
              <span>マイページ</span>
            </NavLink>
          )}
          <NavLink to="/users" className={navClass}>
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>プレイヤー一覧</span>
          </NavLink>
          <NavLink to="/guide" className={navClass}>
            <BookOpen className="h-4 w-4" aria-hidden="true" />
            <span>使い方・導入</span>
          </NavLink>
          {user && (
            <>
              <NavLink to="/mypage/history" className={navClass}>
                <History className="h-4 w-4" aria-hidden="true" />
                <span>履歴・比較</span>
              </NavLink>
              <NavLink to="/settings" className={navClass}>
                <Settings className="h-4 w-4" aria-hidden="true" />
                <span>設定</span>
              </NavLink>
            </>
          )}

          {user ? (
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="ml-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>ログアウト</span>
            </button>
          ) : (
            <div className="ml-1 flex items-center gap-2">
              <Link
                to="/login"
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-800"
              >
                ログイン
              </Link>
              <Link
                to="/signup"
                className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
              >
                新規登録
              </Link>
            </div>
          )}
        </nav>
      </div>
    </header>
  );
}
