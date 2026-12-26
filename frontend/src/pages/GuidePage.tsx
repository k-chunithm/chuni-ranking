import { useState } from 'react';
import { Check, Copy, ExternalLink, Laptop, Smartphone } from 'lucide-react';
import { getBookmarkletLoaderUrl } from '../lib/api';

export function GuidePage() {
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'ios' | 'android' | 'pc'>('ios');

  const loaderUrl = getBookmarkletLoaderUrl();
  const bookmarkletCode = `javascript:(function(){var e=document.createElement("script");e.src="${loaderUrl}?t="+Date.now();document.body.appendChild(e)})();`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(bookmarkletCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <div>
        <h1 className="text-2xl font-black text-white sm:text-3xl">
          ブックマークレットの導入・使い方
        </h1>
        <p className="mt-2 text-sm text-slate-300">
          お使いのブラウザに以下のブックマークレットを1回登録するだけで、いつでも CHUNITHM-NET
          から全国ランキング順位を取得・更新できます。
        </p>
      </div>

      {/* Step 1: Copy Bookmarklet */}
      <section className="rounded-2xl border border-sky-500/30 bg-slate-900/95 p-6 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-black text-sky-300">
            STEP 1. ブックマークレット用コードをコピー
          </h2>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-black text-slate-950 transition hover:bg-sky-400"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                <span>コピーしました！</span>
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" aria-hidden="true" />
                <span>コードをコピー</span>
              </>
            )}
          </button>
        </div>

        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5">
          <code className="break-all font-mono text-xs text-sky-200">{bookmarkletCode}</code>
        </div>

        <p className="mt-2.5 text-xs text-slate-400">
          ※全ユーザー共通のコードです。CHUNITHM-NET の仕様変更時もサーバー側で自動対応するため、再登録は不要です。
        </p>
      </section>

      {/* Step 2: OS / Browser instructions */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-6">
        <h2 className="text-base font-black text-white">
          STEP 2. ブラウザへのブックマーク登録＆実行手順
        </h2>

        <div className="mt-4 flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('ios')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              activeTab === 'ios'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>iPhone / iPad (Safari・Chrome)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('android')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              activeTab === 'android'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Android (Chrome)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('pc')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              activeTab === 'pc'
                ? 'bg-sky-500 text-slate-950'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <Laptop className="h-3.5 w-3.5" aria-hidden="true" />
            <span>PC (Chrome / Edge / Firefox)</span>
          </button>
        </div>

        <div className="mt-4 space-y-3 text-sm leading-relaxed text-slate-300">
          {activeTab === 'ios' && (
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>このページを一度普通にブックマークに追加し、名前を分かりやすく「<b>チュニランク更新</b>」などにします。</li>
              <li>ブラウザのブックマーク一覧から「編集」を押して先ほどのブックマークを選び、<b>URL欄をすべて消して STEP 1 でコピーしたコードを貼り付けて保存</b>します。</li>
              <li>
                <a
                  href="https://new.chunithm-net.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-sky-400 underline"
                >
                  CHUNITHM-NET <ExternalLink className="h-3.5 w-3.5" />
                </a>{' '}
                にアクセスし、SEGA IDでログインしてホーム画面を開きます。
              </li>
              <li>ブックマーク一覧（またはアドレスバーに「チュニランク更新」と入力）から登録したブックマークをタップすると、取得画面が立ち上がります。</li>
            </ol>
          )}

          {activeTab === 'android' && (
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>Chrome右上のメニューから「☆（ブックマークに追加）」を押し、直後に表示される「編集」をタップします。</li>
              <li>名前に「<b>チュニランク更新</b>」、<b>URL欄に STEP 1 でコピーしたコードを貼り付けて保存</b>します。</li>
              <li>
                <a
                  href="https://new.chunithm-net.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-sky-400 underline"
                >
                  CHUNITHM-NET <ExternalLink className="h-3.5 w-3.5" />
                </a>{' '}
                にログインし、ホーム画面を表示します。
              </li>
              <li>
                <b>重要（Android Chromeの仕様）</b>: ブックマーク一覧から直接タップしても動作しないため、<b>上部のアドレスバー（URL欄）をタップして「チュニランク更新」と入力し、候補に出てくる☆マーク付きの項目をタップ</b>して実行してください。
              </li>
            </ol>
          )}

          {activeTab === 'pc' && (
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>ブラウザのブックマークバーを右クリックし、「ページを追加...（または新しいブックマーク）」を選択します。</li>
              <li>名前に「<b>チュニランク更新</b>」、<b>URL欄に STEP 1 でコピーしたコードを貼り付けて保存</b>します。</li>
              <li>
                <a
                  href="https://new.chunithm-net.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-bold text-sky-400 underline"
                >
                  CHUNITHM-NET <ExternalLink className="h-3.5 w-3.5" />
                </a>{' '}
                にログインし、ホーム画面を開いた状態でブックマークバーの「チュニランク更新」をクリックします。
              </li>
            </ol>
          )}
        </div>
      </section>

      {/* Step 3: Notes */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-xs leading-relaxed text-slate-400">
        <h2 className="mb-2 text-sm font-bold text-slate-200">ご利用上の前提とサーバー負荷配慮について</h2>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>CHUNITHM-NET で楽曲別レコード・全国ランキングを閲覧するには、公式のスタンダードコース利用権が必要です。</li>
          <li>楽曲別全国ランキングはサーバー負荷に配慮した少数並列（既定50ms間隔・最大3並列／100ms・2並列／200ms・直列から選択可）＋軽量パーサーで高速取得します。さらに、すでに「理論値(1,010,000)で1位記録済」の順位不変譜面やジャンル情報は自動スキップ・キャッシュされます。</li>
          <li>取得中は画面を閉じずにお待ちください。急ぎの場合はモーダル内の「中断してここまでの結果を送信」ボタンで途中保存も可能です。</li>
        </ul>
      </section>
    </div>
  );
}
