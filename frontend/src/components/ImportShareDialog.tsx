import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Share2,
  X,
} from 'lucide-react';
import {
  buildImportDiffTweetText,
  formatShareFileName,
  generateImportDiffSharePng,
} from '../lib/shareImage';
import type { AuthUser, CommitImportResponse } from '../lib/types';

export function ImportShareDialog({
  open,
  commitResult,
  user,
  onClose,
}: {
  open: boolean;
  commitResult: CommitImportResponse;
  user: AuthUser | null;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const tweetInputId = useId();

  const [showPlayerInfo, setShowPlayerInfo] = useState(true);
  const [includeNegativeDiffs, setIncludeNegativeDiffs] = useState(true);
  const [tweetText, setTweetText] = useState(() =>
    buildImportDiffTweetText(commitResult, true)
  );
  const [textEditedManually, setTextEditedManually] = useState(false);

  const [pngBlob, setPngBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [copiedFlag, setCopiedFlag] = useState(false);
  const feedbackTimerRef = useRef<number | null>(null);
  const lastAnnouncedRef = useRef('');

  const fileName = useMemo(
    () => formatShareFileName(commitResult.executedAt),
    [commitResult.executedAt]
  );

  // スマホ (iOS Safari / Android Chrome 等) の Web Share API ファイル共有対応判定
  const canNativeShareFiles = useMemo(() => {
    if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') {
      return false;
    }
    try {
      const probe = new File([new Uint8Array([137, 80, 78, 71])], 'probe.png', {
        type: 'image/png',
      });
      return navigator.canShare({ files: [probe] });
    } catch {
      return false;
    }
  }, []);

  const showStatusFeedback = (type: 'ok' | 'err', rawMessage: string) => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    // VoiceOver 等で同一メッセージ再通知がスキップされないよう NBSP を付与切替
    let message = rawMessage;
    if (message === lastAnnouncedRef.current) {
      message += '\u00A0';
    }
    lastAnnouncedRef.current = message;

    setFeedback({ type, text: message });
    if (type === 'ok') setCopiedFlag(true);

    feedbackTimerRef.current = window.setTimeout(() => {
      setCopiedFlag(false);
      setFeedback(null);
    }, 4500);
  };

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // トグル切替時に未手動編集なら投稿テキストも同期更新
  useEffect(() => {
    if (!textEditedManually) {
      setTweetText(buildImportDiffTweetText(commitResult, includeNegativeDiffs));
    }
  }, [commitResult, includeNegativeDiffs, textEditedManually]);

  // モーダルオープン時・オプション変更時に高解像度PNGを事前レンダリング
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setGenerating(true);
    setGenError(null);

    generateImportDiffSharePng(commitResult, user, {
      showPlayerInfo,
      includeNegativeDiffs,
    })
      .then((blob) => {
        if (cancelled) return;
        setPngBlob(blob);
        setPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return URL.createObjectURL(blob);
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setGenError(
            err instanceof Error ? err.message : '共有用画像の生成に失敗しました'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setGenerating(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, commitResult, user, showPlayerInfo, includeNegativeDiffs]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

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

  const handleDownloadPng = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    showStatusFeedback('ok', 'PNG画像を保存しました。');
  };

  const copyImageToClipboard = async (): Promise<boolean> => {
    if (!pngBlob) return false;
    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard?.write ||
      typeof ClipboardItem === 'undefined'
    ) {
      return false;
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      return true;
    } catch {
      return false;
    }
  };

  const handleCopyImageOnly = async () => {
    const ok = await copyImageToClipboard();
    if (ok) {
      showStatusFeedback(
        'ok',
        '画像をクリップボードにコピーしました！Xの投稿画面でそのまま貼り付けできます。'
      );
    } else {
      showStatusFeedback(
        'err',
        'このブラウザでは画像のクリップボードコピーが制限されています。「画像を保存」をご利用ください。'
      );
    }
  };

  // スマホ向け: OS標準共有シート経由で画像ファイル＋投稿文を直接 X アプリへ渡す
  const handleNativeShare = async () => {
    if (!pngBlob || !navigator.share) return;
    try {
      const file = new File([pngBlob], fileName, { type: 'image/png' });
      await navigator.share({
        files: [file],
        text: tweetText,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return; // ユーザーによる共有キャンセル
      }
      showStatusFeedback('err', '共有シートの起動に失敗しました。下のボタンをお試しください。');
    }
  };

  // PC・ブラウザ向け: 画像をクリップボードにコピー（非対応時は自動ダウンロード）して X 投稿画面を開く
  const handleOpenXIntentWithImage = async () => {
    if (!pngBlob) return;
    const intentUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(tweetText)}`;

    // ユーザージェスチャー内でクリップボード書き込みを開始しつつ X 投稿画面を新規タブで開く
    const copyPromise = copyImageToClipboard();
    window.open(intentUrl, '_blank', 'noopener,noreferrer');

    const copied = await copyPromise;
    if (copied) {
      showStatusFeedback(
        'ok',
        '画像をコピーしてXを開きました！Xの投稿欄で貼り付け（Ctrl+V / ⌘+V）してください。'
      );
    } else {
      handleDownloadPng();
      showStatusFeedback(
        'ok',
        '画像をダウンロードしてXを開きました！Xの投稿画面に画像を添付してください。'
      );
    }
  };

  const hasNegativeDiffs =
    commitResult.summary.rankDownCount + commitResult.summary.droppedOutCount > 0;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, unknown>)}
      className="m-auto w-full max-w-3xl rounded-2xl border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-2xl"
    >
      <div className="max-h-[90vh] overflow-y-auto p-4 sm:p-6 space-y-4">
        {/* ヘッダー */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-3.5">
          <div>
            <h1 id={titleId} className="text-lg font-black text-white sm:text-xl">
              更新差分を画像化してX（Twitter）で共有
            </h1>
            <p className="mt-0.5 text-xs text-slate-400">
              {canNativeShareFiles
                ? '「Xアプリ等で画像付き共有」を押すと、画像とテキストをセットでそのままXに投稿できます。'
                : '「画像をコピーしてXを開く」を押すと、開いたXの投稿欄で貼り付け（Ctrl+V / ⌘+V）するだけで画像を添付できます。'}
            </p>
          </div>

          <form method="dialog">
            <button
              type="submit"
              value="close"
              aria-label="閉じる"
              className="rounded-lg border border-slate-700 bg-slate-800 p-2 text-slate-300 transition hover:bg-slate-700 hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </form>
        </div>

        {/* 画像表示オプション */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs">
          <span className="font-bold text-slate-400">表示設定:</span>
          <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-200">
            <input
              type="checkbox"
              checked={showPlayerInfo}
              onChange={(e) => setShowPlayerInfo(e.target.checked)}
              className="h-4 w-4 rounded border-slate-600 accent-sky-500"
            />
            <span>プレイヤー名・RATINGを表示</span>
          </label>

          {(!commitResult.isFirstImport || hasNegativeDiffs) && (
            <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-200">
              <input
                type="checkbox"
                checked={includeNegativeDiffs}
                onChange={(e) => setIncludeNegativeDiffs(e.target.checked)}
                className="h-4 w-4 rounded border-slate-600 accent-sky-500"
              />
              <span>順位下降・圏外落ちも含める</span>
            </label>
          )}
        </div>

        {/* 生成画像プレビュー */}
        <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950 p-2 sm:p-3">
          {genError ? (
            <div className="py-10 text-center text-sm text-rose-300">{genError}</div>
          ) : previewUrl ? (
            <div className="relative">
              <img
                src={previewUrl}
                alt="全国ランキング更新差分レポート画像プレビュー"
                className={`mx-auto max-h-[46vh] w-auto rounded-lg border border-slate-800/90 object-contain transition-opacity ${
                  generating ? 'opacity-50' : 'opacity-100'
                }`}
              />
              {generating && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <Loader2 className="h-7 w-7 animate-spin text-sky-400" aria-hidden="true" />
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 py-16 text-xs text-slate-400">
              <Loader2 className="h-7 w-7 animate-spin text-sky-400" aria-hidden="true" />
              <span>共有用画像を生成しています...</span>
            </div>
          )}
        </div>

        {/* 投稿文編集欄 */}
        <div>
          <label
            htmlFor={tweetInputId}
            className="mb-1.5 block text-xs font-bold text-slate-300"
          >
            投稿テキスト（自由に編集できます）
          </label>
          <textarea
            id={tweetInputId}
            rows={4}
            value={tweetText}
            onChange={(e) => {
              setTweetText(e.target.value);
              setTextEditedManually(true);
            }}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs leading-relaxed text-white focus:border-sky-500 focus:outline-none sm:text-sm"
          />
        </div>

        {/* ライブ通知ステータス領域 (Modern Web Guidance: レイアウトシフトを防ぎ opacity で表示切替する role="status") */}
        <div
          role="status"
          aria-live="polite"
          className={`flex min-h-[38px] items-center rounded-xl border px-3.5 py-2 text-xs font-semibold transition-opacity ${
            feedback
              ? feedback.type === 'ok'
                ? 'border-emerald-500/40 bg-emerald-950/50 text-emerald-200 opacity-100'
                : 'border-rose-500/40 bg-rose-950/50 text-rose-200 opacity-100'
              : 'pointer-events-none border-transparent opacity-0'
          }`}
        >
          {feedback?.text ?? ''}
        </div>

        {/* アクションボタン群 */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          {canNativeShareFiles && (
            <button
              type="button"
              disabled={!pngBlob || generating}
              onClick={handleNativeShare}
              className="inline-flex flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-sky-500 px-5 py-3 text-sm font-black text-slate-950 shadow-lg shadow-sky-500/20 transition hover:bg-sky-400 disabled:opacity-50"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              <span>Xアプリ等で画像付き共有</span>
            </button>
          )}

          <button
            type="button"
            disabled={!pngBlob || generating}
            onClick={handleOpenXIntentWithImage}
            className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl px-5 py-3 text-sm font-black transition disabled:opacity-50 ${
              canNativeShareFiles
                ? 'border border-slate-700 bg-slate-950 text-white hover:border-sky-400 hover:bg-slate-800'
                : 'flex-1 bg-sky-500 text-slate-950 shadow-lg shadow-sky-500/20 hover:bg-sky-400'
            }`}
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            <span>画像をコピーしてXを開く</span>
          </button>

          <button
            type="button"
            onClick={handleCopyImageOnly}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:border-slate-500 hover:bg-slate-700"
          >
            {copiedFlag ? (
              <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>画像をコピー</span>
          </button>

          <button
            type="button"
            disabled={!previewUrl || generating}
            onClick={handleDownloadPng}
            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-200 transition hover:border-slate-500 hover:bg-slate-700 disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>画像を保存</span>
          </button>
        </div>
      </div>
    </dialog>
  );
}
