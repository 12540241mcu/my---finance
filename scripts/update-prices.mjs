/**
 * WealthNote 台股／ETF 每日收盤價與匯率免費自動抓取腳本
 *
 * 執行環境：GitHub Actions (Node.js 20+) 或本機
 * - 本機乾跑測試（不需金鑰、不寫入 Firestore）：node scripts/update-prices.mjs --dry-run
 * - 正式寫入 Firestore：設定環境變數 FIREBASE_SERVICE_ACCOUNT（或相容 FIREBASE_SERVICE_ACCOUNT_JSON）
 *
 * 資料來源（皆為台灣官方免費 OpenAPI，無須 API Key，適用 Firebase Spark 免費方案）：
 * 1. 臺灣證券交易所（TWSE）OpenAPI：上市股票與 ETF 每日收盤價
 * 2. 證券櫃檯買賣中心（TPEx）OpenAPI：上櫃股票與 ETF 每日收盤價
 * 3. 台灣銀行牌告匯率公開 CSV（保留外幣帳戶換算功能）
 */

const DEFAULT_SYMBOLS = [
  '0050',
  '0052',
  '0056',
  '006208',
  '00713',
  '00878',
  '00919',
  '00929',
  '2330',
  '2317',
  '2454',
  '2884',
  '00679B',
  '00687B',
];

const SUPPORTED_FX_CURRENCIES = ['USD', 'JPY', 'EUR', 'HKD', 'GBP', 'CNY'];
const IS_DRY_RUN = process.argv.includes('--dry-run');
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TW_SUFFIX_RE = /\.(TW|TWO)$/i;

/**
 * 統一代號正規化函式（與前端 src/lib/symbol.ts 邏輯完全一致）：
 * - 去除前後空白並轉大寫
 * - 自動移除台股上市 `.TW` 與上櫃 `.TWO` 後綴，例如 `0052.TW`、`0052.TWO`、`0052` → `0052`
 */
export function normalizeSymbolKey(rawSymbol) {
  const cleaned = String(rawSymbol ?? '').trim().toUpperCase();
  if (!cleaned) return '';
  return cleaned.replace(TW_SUFFIX_RE, '');
}

function getTaipeiTodayIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** 驗證 YYYY-MM-DD 是否為真實存在的日曆日期 */
function isValidIsoDate(iso) {
  if (!ISO_DATE_RE.test(iso)) return false;
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

/**
 * 嚴格解析民國日期（如 "1151224"、"115/12/24"）或西元日期（"20261224"、"2026-12-24"）
 * 為 YYYY-MM-DD；無法辨識或非合法日期時回傳 null（絕不用今日假日期覆蓋）。
 */
export function parseOfficialDateToIso(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;

  if (isValidIsoDate(str)) return str;

  // 處理分隔符格式：115/12/24 或 2026/12/24
  const slashMatch = /^(\d{3,4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(str);
  if (slashMatch) {
    const rawYear = Number(slashMatch[1]);
    const year = rawYear < 1911 ? rawYear + 1911 : rawYear;
    const mm = String(Number(slashMatch[2])).padStart(2, '0');
    const dd = String(Number(slashMatch[3])).padStart(2, '0');
    const iso = `${year}-${mm}-${dd}`;
    return isValidIsoDate(iso) ? iso : null;
  }

  const digits = str.replace(/\D/g, '');
  if (digits.length === 7) {
    const year = Number(digits.slice(0, 3)) + 1911;
    const iso = `${year}-${digits.slice(3, 5)}-${digits.slice(5, 7)}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  if (digits.length === 8) {
    const iso = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
    return isValidIsoDate(iso) ? iso : null;
  }
  return null;
}

function parsePositivePrice(val) {
  if (val == null) return null;
  const cleaned = String(val).replace(/,/g, '').trim();
  if (!cleaned || cleaned === '--' || cleaned === '---') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

async function fetchWithRetry(url, { retries = 2, timeoutMs = 25_000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'WealthNote-PriceSync/2.0',
          Accept: 'application/json, text/plain, */*',
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        const waitMs = 1500 * (attempt + 1);
        console.warn(
          `[Retry ${attempt + 1}/${retries}] ${url} 失敗（${err.message}），${waitMs}ms 後重試...`,
        );
        await new Promise((r) => setTimeout(r, waitMs));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

/**
 * 查詢 TWSE 大盤每日成交資訊（FMTQIK）以取得最新的官方實際交易日。
 * 僅在 STOCK_DAY_ALL 個別列未帶 Date 欄位時作為權威交易日備援，避免休假日誤填今日日期。
 */
async function fetchTwseLatestTradingDate() {
  try {
    const res = await fetchWithRetry(
      'https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK',
      { retries: 1, timeoutMs: 15_000 },
    );
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) return null;

    let latest = null;
    for (const row of rows) {
      const iso = parseOfficialDateToIso(row.Date);
      if (iso && (!latest || iso > latest)) {
        latest = iso;
      }
    }
    return latest;
  } catch (err) {
    console.warn('[TWSE 交易日備援查詢失敗]', err.message);
    return null;
  }
}

/** 抓取臺灣證券交易所（TWSE）上市股票與 ETF 每日收盤價 */
async function fetchTwseClosingPrices() {
  const url = 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
  const res = await fetchWithRetry(url);
  const rows = await res.json();

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('TWSE STOCK_DAY_ALL 回傳空資料（可能為非交易日或官方維護中）');
  }

  // 檢查回應列是否帶有合法 Date 欄位；若無則向 TWSE FMTQIK 查詢最新交易日
  let fallbackTradingDate = null;
  const hasRowDate = rows.some((r) => parseOfficialDateToIso(r.Date) !== null);
  if (!hasRowDate) {
    fallbackTradingDate = await fetchTwseLatestTradingDate();
    if (!fallbackTradingDate) {
      console.warn(
        '[TWSE 警告] STOCK_DAY_ALL 未提供 Date 欄位且無法取得最新交易日，略過無日期項目以防覆寫 priceDate',
      );
    }
  }

  const map = new Map();

  for (const row of rows) {
    const symbol = normalizeSymbolKey(row.Code);
    const close = parsePositivePrice(row.ClosingPrice);
    const priceDate = parseOfficialDateToIso(row.Date) ?? fallbackTradingDate;

    if (!symbol || close === null || !priceDate) continue;

    map.set(symbol, {
      symbol,
      marketSymbol: `${symbol}.TW`,
      name: String(row.Name ?? symbol).trim(),
      market: 'TWSE',
      currency: 'TWD',
      close,
      closePrice: close, // 同步保留舊欄位名，確保前後端完全相容
      priceDate,
      source: 'TWSE',
    });
  }

  return map;
}

/** 抓取證券櫃檯買賣中心（TPEx）上櫃股票與 ETF 每日收盤價 */
async function fetchTpexClosingPrices() {
  const url =
    'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes';
  const res = await fetchWithRetry(url);
  const rows = await res.json();

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('TPEx OpenAPI 回傳空資料（可能為非交易日或官方維護中）');
  }

  const map = new Map();

  for (const row of rows) {
    const symbol = normalizeSymbolKey(row.SecuritiesCompanyCode);
    const close = parsePositivePrice(row.Close);
    const priceDate = parseOfficialDateToIso(row.Date);

    if (!symbol || close === null || !priceDate) continue;

    map.set(symbol, {
      symbol,
      marketSymbol: `${symbol}.TWO`,
      name: String(row.CompanyName ?? symbol).trim(),
      market: 'TPEX',
      currency: 'TWD',
      close,
      closePrice: close,
      priceDate,
      source: 'TPEx',
    });
  }

  return map;
}

/** 抓取台灣銀行牌告匯率 CSV（保留既有外幣資產估值同步） */
async function fetchBotFxRates() {
  const url = 'https://rate.bot.com.tw/xrt/flcsv/0/day';
  const res = await fetchWithRetry(url, { retries: 1, timeoutMs: 15_000 });
  const csvText = await res.text();
  const lines = csvText.split(/\r?\n/).slice(1);
  const rateDate = getTaipeiTodayIso();
  const rates = [];

  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = line.split(',').map((c) => c.trim());
    const currency = cols[0];
    if (!SUPPORTED_FX_CURRENCIES.includes(currency)) continue;

    const spotBuy = parsePositivePrice(cols[3]);
    const spotSell = parsePositivePrice(cols[13]);
    const cashBuy = parsePositivePrice(cols[2]);
    const cashSell = parsePositivePrice(cols[12]);

    let midRate = null;
    if (spotBuy !== null && spotSell !== null) {
      midRate = Number(((spotBuy + spotSell) / 2).toFixed(4));
    } else if (cashBuy !== null && cashSell !== null) {
      midRate = Number(((cashBuy + cashSell) / 2).toFixed(4));
    }

    if (midRate !== null) {
      rates.push({
        pair: `${currency}_TWD`,
        baseCurrency: currency,
        quoteCurrency: 'TWD',
        rate: midRate,
        rateDate,
        source: 'Bank of Taiwan',
      });
    }
  }

  return rates;
}

async function initFirestoreAdmin() {
  const rawJson = (
    process.env.FIREBASE_SERVICE_ACCOUNT ||
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON ||
    ''
  ).trim();

  if (!rawJson) {
    throw new Error(
      '缺少環境變數 FIREBASE_SERVICE_ACCOUNT（請於 GitHub Repository Secrets 新增 FIREBASE_SERVICE_ACCOUNT 並貼上 Firebase Service Account JSON 金鑰）',
    );
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawJson);
  } catch (err) {
    throw new Error(
      `FIREBASE_SERVICE_ACCOUNT JSON 格式無效，請確認貼上的是完整 JSON 內容：${err.message}`,
    );
  }

  const { cert, getApps, initializeApp } = await import('firebase-admin/app');
  const { FieldValue, getFirestore } = await import('firebase-admin/firestore');

  if (getApps().length === 0) {
    initializeApp({
      credential: cert(serviceAccount),
    });
  }
  return { db: getFirestore(), FieldValue };
}

/**
 * 彙整所有需同步的台股／ETF 正規化代號，並同時回傳 Firestore 現有報價狀態（用於防覆蓋檢查）。
 */
async function collectTrackedSymbolsAndExisting(db) {
  const symbols = new Set(DEFAULT_SYMBOLS.map(normalizeSymbolKey));

  // 支援透過 workflow_dispatch 輸入額外指定代號（逗號或空白分隔）
  const extraRaw = process.env.EXTRA_SYMBOLS ?? '';
  for (const token of extraRaw.split(/[,，\s]+/)) {
    const normalized = normalizeSymbolKey(token);
    if (normalized) symbols.add(normalized);
  }

  // 讀取現有 marketPrices 文件，納入既有代號並記錄現有 priceDate/close 以防止舊資料覆蓋
  const existingMap = new Map();
  const existingPricesSnap = await db.collection('marketPrices').get();
  existingPricesSnap.forEach((docSnap) => {
    const data = docSnap.data();
    const normalized = normalizeSymbolKey(data.symbol ?? docSnap.id);
    if (!normalized) return;
    symbols.add(normalized);

    if (docSnap.id === normalized) {
      existingMap.set(normalized, {
        priceDate: typeof data.priceDate === 'string' ? data.priceDate : '',
        close: Number(data.close ?? data.closePrice ?? 0),
        hasNormalizedFields:
          typeof data.close === 'number' && data.fetchedAt != null,
      });
    }
  });

  // 自動納入所有使用者 trades 中實際交易過的標的代號（例如 0052.TW -> 0052）
  const tradesSnap = await db.collectionGroup('trades').select('symbol').get();
  tradesSnap.forEach((docSnap) => {
    const normalized = normalizeSymbolKey(docSnap.get('symbol'));
    if (normalized) symbols.add(normalized);
  });

  return {
    trackedSymbols: Array.from(symbols).filter(Boolean).sort(),
    existingMap,
  };
}

async function commitInBatches(db, operations) {
  const BATCH_LIMIT = 400;
  for (let i = 0; i < operations.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    for (const op of operations.slice(i, i + BATCH_LIMIT)) {
      batch.set(op.ref, op.data, { merge: true });
    }
    await batch.commit();
  }
}

async function main() {
  console.log(
    `[WealthNote UpdatePrices] 開始執行（dryRun=${IS_DRY_RUN}, taipeiDate=${getTaipeiTodayIso()}）`,
  );

  let twseError = null;
  let tpexError = null;

  const [twseMap, tpexMap, fxRates] = await Promise.all([
    fetchTwseClosingPrices().catch((err) => {
      twseError = err;
      console.error('[TWSE 錯誤]', err.message);
      return new Map();
    }),
    fetchTpexClosingPrices().catch((err) => {
      tpexError = err;
      console.error('[TPEx 錯誤]', err.message);
      return new Map();
    }),
    fetchBotFxRates().catch((err) => {
      console.warn('[台銀匯率警告]', err.message);
      return [];
    }),
  ]);

  console.log(
    `[WealthNote UpdatePrices] 官方資料抓取結果：TWSE=${twseMap.size} 檔、TPEx=${tpexMap.size} 檔、匯率=${fxRates.length} 組`,
  );

  if (twseMap.size === 0 && tpexMap.size === 0) {
    console.error(
      '[WealthNote UpdatePrices] TWSE 與 TPEx 皆未取得有效收盤價（可能為非交易日或 API 暫時異常），保留 Firestore 現有報價不覆蓋。',
    );
    if (twseError || tpexError) {
      process.exit(1);
    }
    return;
  }

  if (IS_DRY_RUN) {
    const sampleQuotes = DEFAULT_SYMBOLS.map((sym) => {
      const q = twseMap.get(sym) ?? tpexMap.get(sym);
      return q
        ? {
            symbol: q.symbol,
            name: q.name,
            close: q.close,
            priceDate: q.priceDate,
            source: q.source,
          }
        : { symbol: sym, name: '(not_found)', close: null, priceDate: null, source: null };
    });
    console.log('--- 預設追蹤台股／ETF 收盤報價乾跑結果 ---');
    console.table(sampleQuotes);
    console.log('--- 台銀匯率乾跑結果 ---');
    console.table(fxRates);
    return;
  }

  const { db, FieldValue } = await initFirestoreAdmin();
  const { trackedSymbols, existingMap } =
    await collectTrackedSymbolsAndExisting(db);
  console.log(
    `[WealthNote UpdatePrices] 共追蹤 ${trackedSymbols.length} 檔標的：${trackedSymbols.join(', ')}`,
  );

  const writes = [];
  let skippedUnchanged = 0;
  let skippedOlder = 0;
  const notFound = [];

  for (const sym of trackedSymbols) {
    const quote = twseMap.get(sym) ?? tpexMap.get(sym);
    if (!quote) {
      notFound.push(sym);
      continue;
    }

    const existing = existingMap.get(sym);
    if (existing) {
      // 防呆：絕不用較舊的 priceDate 覆蓋資料庫既有較新報價
      if (existing.priceDate && existing.priceDate > quote.priceDate) {
        skippedOlder += 1;
        console.warn(
          `[略過舊價] ${sym}：API 日期 ${quote.priceDate} 早於現有 ${existing.priceDate}`,
        );
        continue;
      }
      // 若為同日同價且已具新版欄位結構，略過重複寫入以節省免費額度（非交易日防覆蓋）
      if (
        existing.priceDate === quote.priceDate &&
        existing.close === quote.close &&
        existing.hasNormalizedFields
      ) {
        skippedUnchanged += 1;
        continue;
      }
    }

    writes.push({
      ref: db.collection('marketPrices').doc(sym),
      data: {
        ...quote,
        fetchedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  }

  for (const fx of fxRates) {
    writes.push({
      ref: db.collection('fxRates').doc(fx.pair),
      data: {
        ...fx,
        fetchedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  }

  if (writes.length > 0) {
    await commitInBatches(db, writes);
  }

  console.log(
    `[WealthNote UpdatePrices] 完成！寫入=${writes.length} 筆、略過同日未變動=${skippedUnchanged} 筆、略過舊價=${skippedOlder} 筆`,
  );
  if (notFound.length > 0) {
    console.log(
      `[WealthNote UpdatePrices] 以下代號未在 TWSE/TPEx 列表中（可能為美股、已下市或代號有誤）：${notFound.join(', ')}`,
    );
  }
}

main().catch((err) => {
  console.error('[WealthNote UpdatePrices] 執行失敗:', err);
  process.exit(1);
});
