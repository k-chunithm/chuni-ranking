import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, FolderPlus, Search, Trash2, X } from 'lucide-react';
import { getJacketUrl } from '../lib/api';
import type {
  ChartRankingRecord,
  Difficulty,
  LevelLabel,
  UserChartList,
} from '../lib/types';

function getDiffBadgeClass(diff: Difficulty): string {
  if (diff === 'ULTIMA') {
    return 'bg-rose-950/90 text-rose-300 border border-rose-500/50';
  }
  if (diff === 'MASTER') {
    return 'bg-purple-950/90 text-purple-300 border border-purple-500/50';
  }
  return 'bg-red-950/80 text-red-300 border border-red-500/40';
}

export function ChartListEditorDialog({
  open,
  editingList,
  records,
  onSave,
  onDelete,
  onClose,
}: {
  open: boolean;
  editingList: UserChartList | null;
  records: ChartRankingRecord[];
  onSave: (input: { name: string; chartIds: number[] }, listId: string | null) => Promise<void>;
  onDelete?: (listId: string) => Promise<void>;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const nameInputId = useId();
  const nameErrorId = useId();
  const searchInputId = useId();

  const [name, setName] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState<'ALL' | LevelLabel>('ALL');
  const [diffFilter, setDiffFilter] = useState<'ALL' | Difficulty>('ALL');
  const [onlySelected, setOnlySelected] = useState(false);

  const [saving, setSaving] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [chartsError, setChartsError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // ダイアログを開くたびに対象リストの状態を初期化
  useEffect(() => {
    if (!open) return;
    setName(editingList ? editingList.name : '');
    setSelectedIds(new Set(editingList ? editingList.chartIds : []));
    setSearchQuery('');
    setLevelFilter('ALL');
    setDiffFilter('ALL');
    setOnlySelected(false);
    setConfirmingDelete(false);
    setNameError(null);
    setChartsError(null);
    setError(null);
  }, [open, editingList]);

  // Modern Web Guidance: ネイティブ <dialog> の showModal() 制御と closedby フォールバック
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    let removeFallback: (() => void) | undefined;
    if (
      typeof HTMLDialogElement !== 'undefined' &&
      !('closedBy' in HTMLDialogElement.prototype)
    ) {
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = e.target === dialog && isOutside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && e.target === dialog && isOutside(e)) {
          dialog.close();
        }
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      removeFallback = () => {
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
      removeFallback?.();
    };
  }, [onClose]);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return records.filter((r) => {
      if (onlySelected && !selectedIds.has(r.chartId)) return false;
      if (levelFilter !== 'ALL' && r.levelLabel !== levelFilter) return false;
      if (diffFilter !== 'ALL' && r.difficulty !== diffFilter) return false;
      if (q) {
        const hitTitle = r.title.toLowerCase().includes(q);
        const hitArtist = (r.artist || '').toLowerCase().includes(q);
        if (!hitTitle && !hitArtist) return false;
      }
      return true;
    });
  }, [records, onlySelected, selectedIds, levelFilter, diffFilter, searchQuery]);

  const toggleChart = (chartId: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(chartId)) {
        next.delete(chartId);
      } else {
        next.add(chartId);
      }
      if (next.size > 0) {
        setChartsError(null);
      }
      return next;
    });
  };

  const selectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const r of filteredRecords) {
        next.add(r.chartId);
      }
      if (next.size > 0) {
        setChartsError(null);
      }
      return next;
    });
  };

  const clearAllSelection = () => {
    setSelectedIds(new Set());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    const missingName = !trimmed;
    const missingCharts = selectedIds.size === 0;

    setNameError(missingName ? 'リスト名を入力してください' : null);
    setChartsError(missingCharts ? 'リストに入れる曲を1曲以上選択してください' : null);

    if (missingName) {
      nameInputRef.current?.focus();
    }
    if (missingName || missingCharts) {
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          name: trimmed,
          chartIds: Array.from(selectedIds),
        },
        editingList ? editingList.id : null
      );
      dialogRef.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'リストの保存に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!editingList || !onDelete) return;
    setSaving(true);
    setError(null);
    try {
      await onDelete(editingList.id);
      dialogRef.current?.close();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'リストの削除に失敗しました');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, unknown>)}
      className="m-auto w-full max-w-2xl rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl"
    >
      <form onSubmit={handleSubmit} noValidate className="flex max-h-[88vh] flex-col">
        {/* ヘッダー */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-400">
              <FolderPlus className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h1 id={titleId} className="text-base font-black text-white sm:text-lg">
                {editingList ? 'マイリストを編集' : '新しいマイリストを作成'}
              </h1>
              <p className="text-xs text-slate-400">
                選択した譜面だけをマイページのテーブルに絞り込んで表示できます
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label="閉じる"
            className="rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-300 transition hover:bg-slate-700 hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* コンテンツ領域 */}
        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-4 sm:px-6">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-950/50 px-3.5 py-2.5 text-xs font-semibold text-rose-200"
            >
              {error}
            </div>
          )}

          {/* リスト名入力 */}
          <div>
            <label
              htmlFor={nameInputId}
              className="mb-1.5 block text-xs font-bold text-slate-300"
            >
              リスト名（必須・40文字以内）
            </label>
            <input
              ref={nameInputRef}
              id={nameInputId}
              name="listName"
              type="text"
              required
              maxLength={40}
              aria-invalid={nameError ? 'true' : 'false'}
              aria-describedby={nameError ? nameErrorId : undefined}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError && e.target.value.trim()) {
                  setNameError(null);
                }
              }}
              placeholder="例: 全国1位狙い / TOP10目標 / スコア詰め中"
              className={`w-full rounded-xl border bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none ${
                nameError
                  ? 'border-rose-500 focus:border-rose-400'
                  : 'border-slate-700 focus:border-sky-500'
              }`}
            />
            {nameError && (
              <p id={nameErrorId} role="alert" className="mt-1.5 text-xs font-bold text-rose-400">
                {nameError}
              </p>
            )}
          </div>

          {/* 曲検索 & 絞り込みツールバー */}
          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3">
            <div className="relative">
              <label htmlFor={searchInputId} className="sr-only">
                追加する曲名・アーティストを検索
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id={searchInputId}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="追加したい曲名・アーティスト名で検索..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 pl-9 pr-3 text-xs text-white placeholder-slate-500 focus:border-sky-500 focus:outline-none sm:text-sm"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(['ALL', '16', '15+', '15'] as const).map((lv) => (
                  <button
                    key={lv}
                    type="button"
                    onClick={() => setLevelFilter(lv)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      levelFilter === lv
                        ? 'bg-sky-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {lv === 'ALL' ? '全Lv' : `Lv.${lv}`}
                  </button>
                ))}

                {(['ALL', 'MASTER', 'ULTIMA'] as const).map((df) => (
                  <button
                    key={df}
                    type="button"
                    onClick={() => setDiffFilter(df)}
                    className={`rounded-md px-2 py-1 text-[11px] font-bold transition ${
                      diffFilter === df
                        ? 'bg-indigo-500 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {df === 'ALL' ? '全難易度' : df === 'MASTER' ? 'MAS' : 'ULT'}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => setOnlySelected((v) => !v)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                    onlySelected
                      ? 'bg-emerald-500 text-slate-950'
                      : 'border border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  選択中のみ ({selectedIds.size})
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={selectAllVisible}
                  disabled={filteredRecords.length === 0}
                  className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 font-bold text-sky-300 transition hover:bg-slate-700 disabled:opacity-40"
                >
                  表示中を全選択
                </button>
                <button
                  type="button"
                  onClick={clearAllSelection}
                  disabled={selectedIds.size === 0}
                  className="rounded-md border border-slate-700 bg-slate-800 px-2 py-1 font-bold text-slate-300 transition hover:bg-slate-700 disabled:opacity-40"
                >
                  全解除
                </button>
              </div>
            </div>
          </div>

          {/* 譜面チェックリスト */}
          <div>
            <div
              className={`max-h-[38vh] divide-y divide-slate-800/80 overflow-y-auto rounded-xl border bg-slate-950/60 ${
                chartsError ? 'border-rose-500' : 'border-slate-800'
              }`}
            >
              {filteredRecords.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  条件に一致する譜面がありません。
                </div>
              ) : (
                filteredRecords.map((rec) => {
                  const checked = selectedIds.has(rec.chartId);
                  return (
                    <label
                      key={rec.chartId}
                      className={`flex cursor-pointer items-center justify-between gap-2.5 px-3 py-2 transition ${
                        checked ? 'bg-sky-500/10 hover:bg-sky-500/15' : 'hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChart(rec.chartId)}
                          className="h-4 w-4 shrink-0 rounded border-slate-600 accent-sky-500"
                        />
                        <img
                          src={getJacketUrl(rec.imageId)}
                          alt=""
                          loading="lazy"
                          width={32}
                          height={32}
                          className="h-8 w-8 shrink-0 rounded-md border border-slate-700/80 bg-slate-800 object-cover"
                        />
                        <div className="min-w-0">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`inline-block shrink-0 rounded px-1 py-0.5 text-[9px] font-black leading-none ${getDiffBadgeClass(
                                rec.difficulty
                              )}`}
                            >
                              {rec.difficulty === 'ULTIMA'
                                ? 'ULT'
                                : rec.difficulty === 'MASTER'
                                  ? 'MAS'
                                  : 'EXP'}
                            </span>
                            <span className="truncate text-xs font-bold text-white sm:text-sm">
                              {rec.title}
                            </span>
                          </div>
                          <div className="truncate text-[11px] text-slate-400">
                            Lv.{rec.levelLabel}
                            {rec.constValue !== null ? ` (${rec.constValue.toFixed(1)})` : ''}
                            {rec.artist ? ` ・ ${rec.artist}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 text-right">
                        <div
                          className={`text-xs font-black ${
                            rec.currentRank === 1
                              ? 'text-amber-300'
                              : rec.currentRank !== null
                                ? 'text-sky-300'
                                : 'text-slate-500'
                          }`}
                        >
                          {rec.currentRank !== null
                            ? `${rec.currentRank}位`
                            : rec.highScore > 0
                              ? '圏外'
                              : '未プレイ'}
                        </div>
                        {rec.highScore > 0 && (
                          <div className="font-mono text-[10px] text-slate-400">
                            {rec.highScore.toLocaleString('ja-JP')}
                          </div>
                        )}
                      </div>
                    </label>
                  );
                })
              )}
            </div>
            {chartsError && (
              <p role="alert" className="mt-1.5 text-xs font-bold text-rose-400">
                {chartsError}
              </p>
            )}
          </div>
        </div>

        {/* フッター */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800 bg-slate-950/80 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-300">
              選択中: <b className="text-sky-300">{selectedIds.size}</b> 譜面
            </span>

            {editingList && onDelete && (
              <>
                {!confirmingDelete ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmingDelete(true)}
                    className="ml-2 inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-1.5 text-xs font-bold text-rose-300 transition hover:bg-rose-900/50 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>リストを削除</span>
                  </button>
                ) : (
                  <div className="ml-1 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleConfirmDelete}
                      className="rounded-lg bg-rose-500 px-2.5 py-1.5 text-xs font-black text-white hover:bg-rose-400 disabled:opacity-50"
                    >
                      本当に削除する
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmingDelete(false)}
                      className="rounded-lg border border-slate-700 bg-slate-800 px-2 py-1.5 text-xs font-bold text-slate-300 hover:bg-slate-700"
                    >
                      やめる
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => dialogRef.current?.close()}
              className="rounded-xl border border-slate-700 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
            >
              キャンセル
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-5 py-2 text-xs font-black text-slate-950 transition hover:bg-sky-400 disabled:opacity-50 sm:text-sm"
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>{saving ? '保存中...' : 'リストを保存'}</span>
            </button>
          </div>
        </div>
      </form>
    </dialog>
  );
}
