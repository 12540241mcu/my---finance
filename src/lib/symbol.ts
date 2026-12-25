import type { MarketPriceDoc } from '@/types/finance';

const TW_SUFFIX_RE = /\.(TW|TWO)$/i;

/**
 * 統一台股與 ETF 代號正規化函式：
 * - 去除前後空白並轉為大寫
 * - 自動移除台股上市 `.TW` 與上櫃 `.TWO` 後綴，統一以核心代號作為查詢鍵（例如 `0052.TW`、`0052.TWO`、`0052` → `0052`）
 * - 非台股代號（如美股 `VTI`、`AAPL`、`BRK.B`）保留原樣
 */
export function normalizeSymbolKey(rawSymbol: string): string {
  const cleaned = rawSymbol.trim().toUpperCase();
  if (!cleaned) return '';
  return cleaned.replace(TW_SUFFIX_RE, '');
}

/**
 * 依序嘗試多種相容鍵查詢市場報價，確保 `0052`、`0052.TW`、`0052.TWO` 皆可正確命中：
 * 1. 正規化核心代號（如 `0052` — 新版 Firestore `marketPrices/0052` 標準格式）
 * 2. 原始代號（如 `0052.TW` — 相容既有測試與舊版文件）
 * 3. 補上 `.TW` / `.TWO` 後綴（相容尚未遷移的舊版 Firestore 文件）
 */
export function lookupMarketPrice(
  marketPrices: Readonly<Record<string, MarketPriceDoc>>,
  symbol: string,
): MarketPriceDoc | undefined {
  const rawUpper = symbol.trim().toUpperCase();
  if (!rawUpper) return undefined;

  const normalized = normalizeSymbolKey(rawUpper);

  return (
    marketPrices[rawUpper] ??
    marketPrices[normalized] ??
    marketPrices[`${normalized}.TW`] ??
    marketPrices[`${normalized}.TWO`]
  );
}
