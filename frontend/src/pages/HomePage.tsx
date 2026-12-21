import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Bookmark, LineChart, ShieldCheck, Trophy, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { PublicUserListItem } from '../lib/types';

export function HomePage() {
  const { user } = useAuth();
  const [topUsers, setTopUsers] = useState<PublicUserListItem[]>([]);

  useEffect(() => {
    api
      .listPublicUsers('', 'total')
      .then((res) => setTopUsers(res.users.filter((u) => u.isPublic !== false).slice(0, 6)))
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-14">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-3xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-sky-950/60 px-6 py-12 sm:px-10 sm:py-16">
        <div className="relative z-10 max-w-3xl space-y-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/30 bg-sky-500/10 px-3.5 py-1 text-xs font-bold text-sky-300">
            <span>Lv.15 / Lv.15+ / Lv.16 全譜面対応</span>
          </div>

          <h1 className="text-3xl font-black leading-tight tracking-tight text-white sm:text-5xl">
            CHUNITHM 高難易度帯の
            <br />
            <span className="bg-gradient-to-r from-sky-400 to-indigo-400 bg-clip-text text-transparent">
              全国ランキング順位と推移
            </span>
            を一元管理
          </h1>

          <p className="text-base leading-relaxed text-slate-300 sm:text-lg">
            CHUNITHM-NET 上でブックマークレットを1回実行するだけで、Lv.15・15+・16
            の全プレイ済み譜面の全国順位・100位ボーダースコア・理論値人数を自動記録。過去の実行履歴から順位の変動グラフも一目で確認できます。
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            {user ? (
              <Link
                to="/mypage"
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-6 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400"
              >
                <span>マイページを開く</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                to="/signup"
                className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-6 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400"
              >
                <span>無料でアカウント作成</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            <Link
              to="/guide"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-5 py-3.5 text-sm font-bold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
            >
              <Bookmark className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <span>ブックマークレット導入手順</span>
            </Link>
            <Link
              to="/users"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/90 px-5 py-3.5 text-sm font-bold text-slate-200 transition hover:border-slate-500 hover:bg-slate-800"
            >
              <Users className="h-4 w-4 text-indigo-400" aria-hidden="true" />
              <span>プレイヤー一覧を見る</span>
            </Link>
          </div>
        </div>
      </section>

      {/* Feature Grid */}
      <section aria-label="主な機能" className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
          <div className="mb-3 inline-flex rounded-xl bg-sky-500/15 p-3 text-sky-400">
            <BarChart3 className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-white">Lv.15〜16 全国順位を一覧俯瞰</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            1曲ずつページを開かなくても、TOP100ランクイン曲・順位帯別の統計・圏外曲の「あと何点で100位ボーダーか」までソート＆絞り込みできます。
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
          <div className="mb-3 inline-flex rounded-xl bg-indigo-500/15 p-3 text-indigo-400">
            <LineChart className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-white">過去からの順位・ボーダー推移</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            ブックマークレット実行ごとのスナップショットを蓄積。譜面ごとの順位推移グラフ（1位が上の反転軸）や2時点間のカスタム比較に対応しています。
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-6">
          <div className="mb-3 inline-flex rounded-xl bg-emerald-500/15 p-3 text-emerald-400">
            <ShieldCheck className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-lg font-bold text-white">安全設計＆公開/非公開の切替</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">
            SEGA IDやパスワードは一切送信せず、メールアドレス不要のユーザーIDのみで登録可能。公開設定でライバルと共有も、完全非公開での個人管理も選べます。
          </p>
        </div>
      </section>

      {/* Public Top Players Preview */}
      {topUsers.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-xl font-black text-white">
              <Trophy className="h-5 w-5 text-amber-400" aria-hidden="true" />
              <span>公開プレイヤー ピックアップ</span>
            </h2>
            <Link
              to="/users"
              className="text-sm font-bold text-sky-400 hover:text-sky-300"
            >
              すべて見る &rarr;
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {topUsers.map((u) => (
              <Link
                key={u.username}
                to={`/users/${encodeURIComponent(u.username)}`}
                className="group rounded-2xl border border-slate-800 bg-slate-900/90 p-4 transition hover:border-sky-500/50 hover:bg-slate-800/80"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-white group-hover:text-sky-300">
                      {u.displayName}
                    </div>
                    <div className="text-xs text-slate-400">
                      @{u.username}
                      {u.chuniPlayerName ? ` ・ ${u.chuniPlayerName}` : ''}
                    </div>
                  </div>
                  {u.chuniRating !== null && (
                    <span className="rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                      Rate {u.chuniRating.toFixed(2)}
                    </span>
                  )}
                </div>

                <div className="mt-3 flex items-baseline justify-between border-t border-slate-800 pt-3">
                  <div>
                    <span className="text-xs text-slate-400">TOP100: </span>
                    <span className="text-xl font-black text-sky-300">{u.rankedInTotal}</span>
                    <span className="ml-0.5 text-xs text-slate-400">譜面</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    Lv16: <b className="text-slate-200">{u.rankedInLv16}</b> / 15+:{' '}
                    <b className="text-slate-200">{u.rankedInLv15p}</b> / 15:{' '}
                    <b className="text-slate-200">{u.rankedInLv15}</b>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
