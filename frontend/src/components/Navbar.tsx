import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BookOpen,
  History,
  LogOut,
  Settings,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export function Navbar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const desktopNavClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
      isActive
        ? 'bg-sky-500/15 text-sky-300'
        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
    }`;

  const mobileNavClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors ${
      isActive
        ? 'bg-sky-500/20 text-sky-300'
        : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
    }`;

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/95 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-3 py-2.5 sm:px-6 sm:py-3">
        {/* 上段: ブランドロゴ + (PC: ナビ全体 / スマホ: ログイン・ログアウト操作のみ右端配置) */}
        <div className="flex items-center justify-between gap-2">
          <Link
            to="/"
            className="flex min-w-0 items-center gap-2 text-base font-black tracking-tight text-white hover:opacity-90 sm:gap-2.5 sm:text-lg"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-sky-400 to-indigo-500 text-slate-950 shadow-md shadow-sky-500/20 sm:h-8 sm:w-8">
              <Trophy className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
            </span>
            <span className="truncate">
              CHUNI <span className="text-sky-400">RANK</span> TRACKER
            </span>
          </Link>

          {/* PC用ナビゲーション */}
          <nav aria-label="メインナビゲーション" className="hidden items-center gap-1.5 md:flex">
            {user && (
              <>
                <NavLink to="/mypage" end className={desktopNavClass}>
                  <BarChart3 className="h-4 w-4" aria-hidden="true" />
                  <span>マイページ</span>
                </NavLink>
                <NavLink to="/mypage/diff" className={desktopNavClass}>
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>更新差分</span>
                </NavLink>
              </>
            )}
            <NavLink to="/users" className={desktopNavClass}>
              <Users className="h-4 w-4" aria-hidden="true" />
              <span>プレイヤー一覧</span>
            </NavLink>
            <NavLink to="/guide" className={desktopNavClass}>
              <BookOpen className="h-4 w-4" aria-hidden="true" />
              <span>使い方・導入</span>
            </NavLink>
            {user && (
              <>
                <NavLink to="/mypage/history" className={desktopNavClass}>
                  <History className="h-4 w-4" aria-hidden="true" />
                  <span>履歴・比較</span>
                </NavLink>
                <NavLink to="/settings" className={desktopNavClass}>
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
                className="ml-1 inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>ログアウト</span>
              </button>
            ) : (
              <div className="ml-1 flex items-center gap-2">
                <Link
                  to="/login"
                  className="whitespace-nowrap rounded-lg border border-slate-700 px-3 py-1.5 text-sm font-semibold text-slate-200 transition hover:bg-slate-800"
                >
                  ログイン
                </Link>
                <Link
                  to="/signup"
                  className="whitespace-nowrap rounded-lg bg-sky-500 px-3.5 py-1.5 text-sm font-bold text-slate-950 transition hover:bg-sky-400"
                >
                  新規登録
                </Link>
              </div>
            )}
          </nav>

          {/* スマホ用: 右上の認証ボタン */}
          <div className="flex shrink-0 items-center gap-1.5 md:hidden">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/');
                }}
                className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span>ログアウト</span>
              </button>
            ) : (
              <>
                <Link
                  to="/login"
                  className="whitespace-nowrap rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-200"
                >
                  ログイン
                </Link>
                <Link
                  to="/signup"
                  className="whitespace-nowrap rounded-lg bg-sky-500 px-2.5 py-1.5 text-xs font-bold text-slate-950"
                >
                  新規登録
                </Link>
              </>
            )}
          </div>
        </div>

        {/* スマホ用下段: 1行に収まる横スクロール対応コンパクトメニュー */}
        <nav
          aria-label="モバイルナビゲーション"
          className="mt-2 flex items-center gap-1 overflow-x-auto border-t border-slate-800/70 pt-2 md:hidden"
        >
          {user && (
            <>
              <NavLink to="/mypage" end className={mobileNavClass}>
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>マイページ</span>
              </NavLink>
              <NavLink to="/mypage/diff" className={mobileNavClass}>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>更新差分</span>
              </NavLink>
            </>
          )}
          <NavLink to="/users" className={mobileNavClass}>
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>プレイヤー一覧</span>
          </NavLink>
          <NavLink to="/guide" className={mobileNavClass}>
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            <span>使い方・導入</span>
          </NavLink>
          {user && (
            <>
              <NavLink to="/mypage/history" className={mobileNavClass}>
                <History className="h-3.5 w-3.5" aria-hidden="true" />
                <span>履歴・比較</span>
              </NavLink>
              <NavLink to="/settings" className={mobileNavClass}>
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                <span>設定</span>
              </NavLink>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
