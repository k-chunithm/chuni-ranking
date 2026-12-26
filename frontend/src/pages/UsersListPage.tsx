import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, Search, Trophy, Users } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import type { PublicUserListItem } from '../lib/types';

function formatDate(iso: string | null): string {
  if (!iso) return '未取得';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ja-JP', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export function UsersListPage() {
  const { user: authUser } = useAuth();
  const canAdminViewPrivate = Boolean(authUser?.isAdmin);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<'total' | 'lv16' | 'lv15p' | 'avg_rank' | 'updated'>('total');
  const [users, setUsers] = useState<PublicUserListItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .listPublicUsers(query, sort)
        .then((res) => setUsers(res.users))
        .catch(() => setUsers([]))
        .finally(() => setLoading(false));
    }, 180);
    return () => clearTimeout(timer);
  }, [query, sort]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-black text-white sm:text-3xl">
            <Users className="h-7 w-7 text-sky-400" aria-hidden="true" />
            <span>プレイヤー一覧</span>
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            登録プレイヤーの一覧です。非公開設定のユーザーは鍵マークが表示され、プロフィールへのアクセスや統計の閲覧はできません。
          </p>
        </div>
      </div>

      {/* 検索 & ソートバー */}
      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-800 bg-slate-900/90 p-4 sm:grid-cols-12">
        <div className="relative sm:col-span-7">
          <label htmlFor="player-search" className="sr-only">
            プレイヤー検索
          </label>
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            id="player-search"
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="表示名・@ユーザーID・CHUNITHM名で検索..."
            className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-5">
          <label htmlFor="player-sort" className="sr-only">
            並び順
          </label>
          <select
            id="player-sort"
            value={sort}
            onChange={(e) => setSort(e.target.value as typeof sort)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-slate-200 focus:border-sky-500 focus:outline-none"
          >
            <option value="total">TOP 100 ランクイン総数順</option>
            <option value="lv16">Lv.16 ランクイン数順</option>
            <option value="lv15p">Lv.15+ ランクイン数順</option>
            <option value="avg_rank">全体平均順位が高い順（圏外101位換算）</option>
            <option value="updated">最終更新が新しい順</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="py-14 text-center text-sm text-slate-400">プレイヤーを検索中...</div>
      ) : users.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 py-14 text-center text-sm text-slate-400">
          該当するプレイヤーが見つかりませんでした。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
          {users.map((u, idx) => {
            const isPrivate = u.isPublic === false;

            if (isPrivate) {
              const privateCardBody = (
                <>
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <Lock
                            className="h-4 w-4 shrink-0 text-amber-400"
                            aria-label="非公開ユーザー"
                          />
                          <h2
                            className={`truncate text-base font-black ${
                              canAdminViewPrivate
                                ? 'text-white group-hover:text-amber-300'
                                : 'text-slate-200'
                            }`}
                          >
                            {u.displayName}
                          </h2>
                        </div>
                        <div className="truncate text-xs text-slate-500">@{u.username}</div>
                      </div>

                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                        <Lock className="h-3 w-3" aria-hidden="true" />
                        <span>非公開</span>
                      </span>
                    </div>

                    <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-950/60 p-3 text-center">
                      <div>
                        <div className="text-[10px] font-bold text-slate-500">TOP 100</div>
                        <div className="pt-1.5 text-xs font-bold text-slate-500">非公開</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold text-slate-500">1位 / TOP10</div>
                        <div className="pt-1.5 text-xs font-bold text-slate-500">非公開</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold text-slate-500">全体平均</div>
                        <div className="pt-1.5 text-xs font-bold text-slate-500">非公開</div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                    <span>Lv16 / 15+ / 15: 非公開</span>
                    {canAdminViewPrivate ? (
                      <span className="font-bold text-amber-300/90">管理者閲覧可 &rarr;</span>
                    ) : (
                      <span>更新: 非公開</span>
                    )}
                  </div>
                </>
              );

              if (canAdminViewPrivate) {
                return (
                  <Link
                    key={u.username}
                    to={`/users/${encodeURIComponent(u.username)}`}
                    className="group flex flex-col justify-between rounded-2xl border border-amber-500/25 bg-slate-900/75 p-5 transition hover:border-amber-400/60 hover:bg-slate-800/80"
                  >
                    {privateCardBody}
                  </Link>
                );
              }

              return (
                <div
                  key={u.username}
                  aria-disabled="true"
                  className="flex cursor-not-allowed select-none flex-col justify-between rounded-2xl border border-slate-800/80 bg-slate-900/55 p-5 opacity-85"
                >
                  {privateCardBody}
                </div>
              );
            }

            return (
              <Link
                key={u.username}
                to={`/users/${encodeURIComponent(u.username)}`}
                className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/90 p-5 transition hover:border-sky-500/50 hover:bg-slate-800/80"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {idx < 3 && sort === 'total' && !query && (
                          <Trophy
                            className={`h-4 w-4 shrink-0 ${
                              idx === 0
                                ? 'text-amber-400'
                                : idx === 1
                                  ? 'text-slate-300'
                                  : 'text-amber-700'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        <h2 className="truncate text-base font-black text-white group-hover:text-sky-300">
                          {u.displayName}
                        </h2>
                      </div>
                      <div className="truncate text-xs text-slate-400">
                        @{u.username}
                        {u.chuniPlayerName ? ` ・ CHUNI: ${u.chuniPlayerName}` : ''}
                      </div>
                    </div>

                    {u.chuniRating !== null && (
                      <span className="shrink-0 rounded-md bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-bold text-amber-300">
                        {u.chuniRating.toFixed(2)}
                      </span>
                    )}
                  </div>

                  <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-slate-950/70 p-3 text-center">
                    <div>
                      <div className="text-[10px] font-bold text-slate-400">TOP 100</div>
                      <div className="text-lg font-black text-sky-300">
                        {u.rankedInTotal ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-slate-400">1位 / TOP10</div>
                      <div className="pt-1 text-sm font-bold text-amber-300">
                        {u.top1Total ?? 0} / {u.top10Total ?? 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold text-slate-400">全体平均</div>
                      <div className="pt-0.5 text-sm font-bold text-white">
                        {u.avgRank !== null ? `${u.avgRank.toFixed(1)}位` : '--'}
                      </div>
                      {u.rankedInAvgRank !== null && u.rankedInAvgRank !== undefined && (
                        <div className="text-[10px] leading-tight text-slate-400">
                          内 {u.rankedInAvgRank.toFixed(1)}位
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-slate-400">
                  <span>
                    Lv16: <b className="text-fuchsia-300">{u.rankedInLv16 ?? 0}</b> ・ 15+:{' '}
                    <b className="text-violet-300">{u.rankedInLv15p ?? 0}</b> ・ 15:{' '}
                    <b className="text-sky-300">{u.rankedInLv15 ?? 0}</b>
                  </span>
                  <span>更新: {formatDate(u.lastImportedAt)}</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
