/**
 * WealthNote 台股／ETF 每日收盤價與匯率免費自動抓取腳本
 *
 * 執行環境：GitHub Actions (Node.js 20+) 或本機
 * - 本機乾跑測試（不需金鑰、不寫入 Firestore）：node scripts/update-prices.mjs --dry-run
 * - 正式寫入 Firestore：設定環境變數 FIREBASE_SERVICE_ACCOUNT（或相容 FIREBASE_SERVICE_ACCOUNT_JSON）
 *
 * 資料來源（皆為台灣官方免費公開資料，無須 API Key，適用 Firebase Spark 免費方案）：
 * 1. TWSE 上市：
 *    - 主端點：https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL
 *    - 休市／空值備援：https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=YYYYMMDD&type=ALLBUT0999&response=json（自動回查近 10 天最近開盤日）
 * 2. TPEx 上櫃：
 *    - 主端點：https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes
 *    - 休市／空值備援：https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=YYYY/MM/DD&response=json（自動回查近 10 天最近開盤日）
 * 3. 台灣銀行牌告匯率 CSV（外幣帳戶估值換算）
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
const LOOKBACK_CALENDAR_DAYS = 10; // 足夠涵蓋週末與春節等連續假期
const IS_DRY_RUN = process.argv.includes('--dry-run');
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TW_SUFFIX_RE = /\.(TW|TWO)$/i;
const MS_PER_DAY = 86_400_000;

/**
 * 統一代號正規化函式（與前端 src/lib/symbol.ts 完全一致）：
 * - 去除空白並轉大寫
 * - 去除 `.TW` 與 `.TWO` 後綴，例如 `0052.TW`、`0052.TWO`、`0052` → `0052`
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

/** 產生從今日（台北時區）往回數 maxDays 天內的所有週一至週五日期清單（YYYY-MM-DD，由新到舊） */
function buildRecentWeekdayCandidates(maxCalendarDays = LOOKBACK_CALENDAR_DAYS) {
  const todayIso = getTaipeiTodayIso();
  const [y, m, d] = todayIso.split('-').map(Number);
  const baseMs = Date.UTC(y, m - 1, d);
  const candidates = [];

  for (let offset = 0; offset <= maxCalendarDays; offset += 1) {
    const dt = new Date(baseMs - offset * MS_PER_DAY);
    const dow = dt.getUTCDay();
    if (dow === 0 || dow === 6) continue; // 略過六、日
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    candidates.push(`${yy}-${mm}-${dd}`);
  }
  return candidates;
}

/** 驗證 YYYY-MM-DD 是否為合法日曆日期 */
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
 * 為 YYYY-MM-DD；無法辨識時回傳 null（絕不用今日休市日期冒充）。
 */
export function parseOfficialDateToIso(raw) {
  if (raw == null) return null;
  const str = String(raw).trim();
  if (!str) return null;

  if (isValidIsoDate(str)) return str;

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
          'User-Agent': 'WealthNote-PriceSync/2.1',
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

/** 查詢 TWSE 大盤每日成交資訊（FMTQIK）作為 STOCK_DAY_ALL 缺少 Date 欄位時的交易日備援 */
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
      if (iso && (!latest || iso > latest)) latest = iso;
    }
    return latest;
  } catch (err) {
    console.warn('[TWSE 交易日備援查詢失敗]', err.message);
    return null;
  }
}

/**
 * TWSE 備援端點（MI_INDEX）：自動往回查近 10 個日曆日，找到最近一個有收盤價的開盤日。
 */
async function fetchTwseWithLookback() {
  const candidates = buildRecentWeekdayCandidates();

  for (const isoDate of candidates) {
    const yyyymmdd = isoDate.replace(/-/g, '');
    const url = `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${yyyymmdd}&type=ALLBUT0999&response=json`;
    try {
      const res = await fetchWithRetry(url, { retries: 1, timeoutMs: 20_000 });
      const json = await res.json();
      if (json?.stat !== 'OK' || !Array.isArray(json.tables)) {
        console.log(`[TWSE 回查] ${isoDate} 無交易資料（休市或尚未公布）`);
        continue;
      }

      const priceDate = parseOfficialDateToIso(json.date) ?? isoDate;
      const quoteTable = json.tables.find(
        (t) =>
          Array.isArray(t.fields) &&
          t.fields.includes('證券代號') &&
          t.fields.includes('收盤價') &&
          Array.isArray(t.data) &&
          t.data.length > 0,
      );
      if (!quoteTable) continue;

      const idxCode = quoteTable.fields.indexOf('證券代號');
      const idxName = quoteTable.fields.indexOf('證券名稱');
      const idxClose = quoteTable.fields.indexOf('收盤價');
      const map = new Map();

      for (const row of quoteTable.data) {
        const symbol = normalizeSymbolKey(row[idxCode]);
        const close = parsePositivePrice(row[idxClose]);
        if (!symbol || close === null) continue;
        map.set(symbol, {
          symbol,
          marketSymbol: `${symbol}.TW`,
          name: String(row[idxName] ?? symbol).trim(),
          market: 'TWSE',
          currency: 'TWD',
          close,
          closePrice: close,
          priceDate,
          source: 'TWSE',
        });
      }

      if (map.size > 0) {
        console.log(
          `[TWSE 回查命中] 使用最近有效交易日 ${priceDate}（共 ${map.size} 檔）`,
        );
        return map;
      }
    } catch (err) {
      console.warn(`[TWSE 回查 ${isoDate} 失敗]`, err.message);
    }
  }

  throw new Error(`TWSE 回查近 ${LOOKBACK_CALENDAR_DAYS} 天皆無有效收盤資料`);
}

/** 抓取臺灣證券交易所（TWSE）上市股票與 ETF 收盤價（OpenAPI 為主、MI_INDEX 歷史回查為備援） */
async function fetchTwseClosingPrices() {
  try {
    const url = 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
    const res = await fetchWithRetry(url);
    const rows = await res.json();

    if (Array.isArray(rows) && rows.length > 0) {
      let fallbackTradingDate = null;
      const hasRowDate = rows.some(
        (r) => parseOfficialDateToIso(r.Date) !== null,
      );
      if (!hasRowDate) {
        fallbackTradingDate = await fetchTwseLatestTradingDate();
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
          closePrice: close,
          priceDate,
          source: 'TWSE',
        });
      }

      if (map.size > 0) {
        return map;
      }
    }
    console.warn('[TWSE OpenAPI] 回傳空資料或缺少有效日期，自動切換近 10 日歷史回查...');
  } catch (err) {
    console.warn(
      `[TWSE OpenAPI 失敗] ${err.message}，自動切換近 10 日歷史回查...`,
    );
  }

  return fetchTwseWithLookback();
}

/**
 * TPEx 備援端點（dailyQuotes）：自動往回查近 10 個日曆日，找到最近一個有收盤價的開盤日。
 */
async function fetchTpexWithLookback() {
  const candidates = buildRecentWeekdayCandidates();

  for (const isoDate of candidates) {
    const slashDate = isoDate.replace(/-/g, '/');
    const url = `https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?date=${slashDate}&response=json`;
    try {
      const res = await fetchWithRetry(url, { retries: 1, timeoutMs: 20_000 });
      const json = await res.json();
      const firstTable = Array.isArray(json?.tables) ? json.tables[0] : null;
      if (
        String(json?.stat ?? '').toLowerCase() !== 'ok' ||
        !firstTable ||
        !Array.isArray(firstTable.data) ||
        firstTable.data.length === 0
      ) {
        console.log(`[TPEx 回查] ${isoDate} 無交易資料（休市或尚未公布）`);
        continue;
      }

      const priceDate = parseOfficialDateToIso(json.date) ?? isoDate;
      const fields = Array.isArray(firstTable.fields) ? firstTable.fields : [];
      const idxCode = Math.max(0, fields.indexOf('代號'));
      const idxName = Math.max(1, fields.indexOf('名稱'));
      const idxClose = Math.max(2, fields.indexOf('收盤'));
      const map = new Map();

      for (const row of firstTable.data) {
        const symbol = normalizeSymbolKey(row[idxCode]);
        const close = parsePositivePrice(row[idxClose]);
        if (!symbol || close === null) continue;
        map.set(symbol, {
          symbol,
          marketSymbol: `${symbol}.TWO`,
          name: String(row[idxName] ?? symbol).trim(),
          market: 'TPEX',
          currency: 'TWD',
          close,
          closePrice: close,
          priceDate,
          source: 'TPEx',
        });
      }

      if (map.size > 0) {
        console.log(
          `[TPEx 回查命中] 使用最近有效交易日 ${priceDate}（共 ${map.size} 檔）`,
        );
        return map;
      }
    } catch (err) {
      console.warn(`[TPEx 回查 ${isoDate} 失敗]`, err.message);
    }
  }

  throw new Error(`TPEx 回查近 ${LOOKBACK_CALENDAR_DAYS} 天皆無有效收盤資料`);
}

/** 抓取證券櫃檯買賣中心（TPEx）上櫃股票與 ETF 收盤價（OpenAPI 為主、dailyQuotes 歷史回查為備援） */
async function fetchTpexClosingPrices() {
  try {
    const url =
      'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes';
    const res = await fetchWithRetry(url);
    const rows = await res.json();

    if (Array.isArray(rows) && rows.length > 0) {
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

      if (map.size > 0) {
        return map;
      }
    }
    console.warn('[TPEx OpenAPI] 回傳空資料，自動切換近 10 日歷史回查...');
  } catch (err) {
    console.warn(
      `[TPEx OpenAPI 失敗] ${err.message}，自動切換近 10 日歷史回查...`,
    );
  }

  return fetchTpexWithLookback();
}

/** 抓取台灣銀行牌告匯率 CSV（保留既有外幣帳戶換算功能） */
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
      `FIREBASE_SERVICE_ACCOUNT JSON 格式無效，請確認貼上完整 JSON 內容：${err.message}`,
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

/** 彙整追蹤代號並讀取現有 marketPrices，防止舊日期覆蓋 */
async function collectTrackedSymbolsAndExisting(db) {
  const symbols = new Set(DEFAULT_SYMBOLS.map(normalizeSymbolKey));

  const extraRaw = process.env.EXTRA_SYMBOLS ?? '';
  for (const token of extraRaw.split(/[,，\s]+/)) {
    const normalized = normalizeSymbolKey(token);
    if (normalized) symbols.add(normalized);
  }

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
          typeof data.close === 'number' &&
          typeof data.closePrice === 'number' &&
          data.fetchedAt != null,
      });
    }
  });

  // 自動納入所有使用者 trades 中實際交易過的標的代號（如 0052.TW -> 0052）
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
      '[WealthNote UpdatePrices] TWSE 與 TPEx（含近 10 日回查）皆未取得有效收盤價，保留 Firestore 現有報價不覆蓋。',
    );
    process.exit(1);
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
        : {
            symbol: sym,
            name: '(not_found)',
            close: null,
            priceDate: null,
            source: null,
          };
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
  let priceWrittenCount = 0;
  let skippedUnchanged = 0;
  let skippedOlder = 0;
  const notFound = [];
  const reportRows = [];

  for (const sym of trackedSymbols) {
    const quote = twseMap.get(sym) ?? tpexMap.get(sym);
    if (!quote) {
      notFound.push(sym);
      continue;
    }

    const existing = existingMap.get(sym);
    if (existing) {
      if (existing.priceDate && existing.priceDate > quote.priceDate) {
        skippedOlder += 1;
        reportRows.push({
          symbol: sym,
          name: quote.name,
          close: existing.close,
          priceDate: existing.priceDate,
          source: quote.source,
          status: 'kept_newer',
        });
        continue;
      }

      if (
        existing.priceDate === quote.priceDate &&
        existing.close === quote.close &&
        existing.hasNormalizedFields
      ) {
        skippedUnchanged += 1;
        reportRows.push({
          symbol: sym,
          name: quote.name,
          close: quote.close,
          priceDate: quote.priceDate,
          source: quote.source,
          status: 'unchanged',
        });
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
    priceWrittenCount += 1;
    reportRows.push({
      symbol: sym,
      name: quote.name,
      close: quote.close,
      priceDate: quote.priceDate,
      source: quote.source,
      status: 'written',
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
    `[WealthNote UpdatePrices] 完成！共寫入 ${writes.length} 筆（報價 ${priceWrittenCount} 筆＋匯率 ${fxRates.length} 筆），同日同價略過 ${skippedUnchanged} 筆，保留較新日期 ${skippedOlder} 筆。`,
  );

  // 明確印出同步標的明細（特別確認 0052 等指標標的已正確寫入 Firestore）
  if (reportRows.length > 0) {
    console.log('--- 本次追蹤標的報價摘要（marketPrices/{symbol}）---');
    console.table(reportRows.slice(0, 25));
    const sample0052 = reportRows.find((r) => r.symbol === '0052');
    if (sample0052) {
      console.log(
        `[範例確認] marketPrices/0052 => name=${sample0052.name}, close=${sample0052.close}, priceDate=${sample0052.priceDate}, source=${sample0052.source}, status=${sample0052.status}`,
      );
    }
  }

  if (notFound.length > 0) {
    console.log(
      `[WealthNote UpdatePrices] 未在 TWSE/TPEx 找到的代號（可能為美股或代號有誤）：${notFound.join(', ')}`,
    );
  }

  // 若單一市場來源完全失敗，輸出明確警告提示
  if (twseError || tpexError) {
    console.warn(
      `[WealthNote UpdatePrices] 提醒：部分市場來源發生錯誤（twse=${twseError?.message ?? 'OK'}, tpex=${tpexError?.message ?? 'OK'}）`,
    );
  }
}

main().catch((err) => {
  console.error('[WealthNote UpdatePrices] 執行失敗:', err);
  process.exit(1);
});
