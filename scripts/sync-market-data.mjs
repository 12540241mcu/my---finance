/**
 * WealthNote 每日市場收盤價與匯率同步腳本
 *
 * 執行環境：GitHub Actions (Node.js 20+) 或本機測試
 * - 本機乾跑測試（不寫入 Firestore）：node scripts/sync-market-data.mjs --dry-run
 * - 正式寫入 Firestore：設定環境變數 FIREBASE_SERVICE_ACCOUNT_JSON 後執行
 *
 * 資料來源（皆為免費官方公開資料，維持 Firebase Spark 免費方案）：
 * 1. TWSE OpenAPI 上市個股／ETF 每日收盤價
 * 2. TPEX OpenAPI 上櫃個股／債券 ETF 每日收盤價
 * 3. 台灣銀行牌告匯率公開 CSV（USD / JPY / EUR / HKD / GBP / CNY 兌 TWD）
 */

const DEFAULT_SYMBOLS = [
  '0050.TW',
  '0056.TW',
  '006208.TW',
  '00878.TW',
  '00919.TW',
  '2330.TW',
  '2884.TW',
  '00679B.TWO',
];

const SUPPORTED_FX_CURRENCIES = ['USD', 'JPY', 'EUR', 'HKD', 'GBP', 'CNY'];
const IS_DRY_RUN = process.argv.includes('--dry-run');

function getTaipeiTodayIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** 將民國日期（例如 "1151224" 或 "115/12/24"）轉為西元 YYYY-MM-DD */
function parseRocDateToIso(raw) {
  if (!raw) return getTaipeiTodayIso();
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length === 7) {
    const rocYear = Number(digits.slice(0, 3));
    const mm = digits.slice(3, 5);
    const dd = digits.slice(5, 7);
    return `${rocYear + 1911}-${mm}-${dd}`;
  }
  if (digits.length === 8) {
    return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  }
  return getTaipeiTodayIso();
}

function parsePositivePrice(val) {
  if (val == null) return null;
  const cleaned = String(val).replace(/,/g, '').trim();
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : null;
}

async function fetchTwseClosingPrices() {
  const url = 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
  const res = await fetch(url, {
    headers: { 'User-Agent': 'WealthNote-Sync/1.0' },
  });
  if (!res.ok) {
    throw new Error(`TWSE OpenAPI 回傳錯誤 HTTP ${res.status}`);
  }
  const rows = await res.json();
  const map = new Map();
  const fallbackDate = getTaipeiTodayIso();

  for (const row of rows) {
    const code = String(row.Code ?? '').trim();
    const closePrice = parsePositivePrice(row.ClosingPrice);
    if (!code || closePrice === null) continue;

    map.set(`${code}.TW`, {
      symbol: `${code}.TW`,
      name: String(row.Name ?? code).trim(),
      market: 'TWSE',
      currency: 'TWD',
      closePrice,
      priceDate: row.Date ? parseRocDateToIso(row.Date) : fallbackDate,
      source: 'TWSE OpenAPI',
    });
  }
  return map;
}

async function fetchTpexClosingPrices() {
  const url =
    'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes';
  const res = await fetch(url, {
    headers: { 'User-Agent': 'WealthNote-Sync/1.0' },
  });
  if (!res.ok) {
    throw new Error(`TPEX OpenAPI 回傳錯誤 HTTP ${res.status}`);
  }
  const rows = await res.json();
  const map = new Map();
  const fallbackDate = getTaipeiTodayIso();

  for (const row of rows) {
    const code = String(row.SecuritiesCompanyCode ?? '').trim();
    const closePrice = parsePositivePrice(row.Close);
    if (!code || closePrice === null) continue;

    map.set(`${code}.TWO`, {
      symbol: `${code}.TWO`,
      name: String(row.CompanyName ?? code).trim(),
      market: 'TPEX',
      currency: 'TWD',
      closePrice,
      priceDate: row.Date ? parseRocDateToIso(row.Date) : fallbackDate,
      source: 'TPEX OpenAPI',
    });
  }
  return map;
}

/**
 * 解析台灣銀行牌告匯率 CSV：
 * 優先取即期買入/賣出中價；若即期無報價（如部分現金幣別），退回現金買入/賣出中價。
 */
async function fetchBotFxRates() {
  const url = 'https://rate.bot.com.tw/xrt/flcsv/0/day';
  const res = await fetch(url, {
    headers: { 'User-Agent': 'WealthNote-Sync/1.0' },
  });
  if (!res.ok) {
    throw new Error(`台銀匯率 CSV 回傳錯誤 HTTP ${res.status}`);
  }
  const csvText = await res.text();
  const lines = csvText.split(/\r?\n/).slice(1);
  const rateDate = getTaipeiTodayIso();
  const rates = [];

  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = line.split(',').map((c) => c.trim());
    const currency = cols[0];
    if (!SUPPORTED_FX_CURRENCIES.includes(currency)) continue;

    // 台銀 flcsv 欄位：0=幣別, 2=現金買入, 3=即期買入, 12=現金賣出, 13=即期賣出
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
  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (!rawJson) {
    throw new Error(
      '缺少環境變數 FIREBASE_SERVICE_ACCOUNT_JSON（請於 GitHub Actions Secrets 設定 Service Account JSON）',
    );
  }
  const { cert, getApps, initializeApp } = await import('firebase-admin/app');
  const { FieldValue, getFirestore } = await import('firebase-admin/firestore');

  if (getApps().length === 0) {
    initializeApp({
      credential: cert(JSON.parse(rawJson)),
    });
  }
  return { db: getFirestore(), FieldValue };
}

async function collectTrackedSymbols(db) {
  const symbols = new Set(DEFAULT_SYMBOLS);

  const existingPricesSnap = await db.collection('marketPrices').select().get();
  existingPricesSnap.forEach((docSnap) => symbols.add(docSnap.id));

  // 自動納入所有使用者 trades 中實際交易過的標的代號
  const tradesSnap = await db.collectionGroup('trades').select('symbol').get();
  tradesSnap.forEach((docSnap) => {
    const sym = docSnap.get('symbol');
    if (typeof sym === 'string' && sym.trim()) {
      symbols.add(sym.trim().toUpperCase());
    }
  });

  return Array.from(symbols).sort();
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
  console.log(`[WealthNote Sync] 開始同步（dryRun=${IS_DRY_RUN}）...`);

  const [twseMap, tpexMap, fxRates] = await Promise.all([
    fetchTwseClosingPrices().catch((err) => {
      console.error('[TWSE 警告]', err.message);
      return new Map();
    }),
    fetchTpexClosingPrices().catch((err) => {
      console.error('[TPEX 警告]', err.message);
      return new Map();
    }),
    fetchBotFxRates().catch((err) => {
      console.error('[台銀匯率警告]', err.message);
      return [];
    }),
  ]);

  console.log(
    `[WealthNote Sync] 已抓取 TWSE=${twseMap.size} 檔、TPEX=${tpexMap.size} 檔、匯率=${fxRates.length} 組`,
  );

  if (IS_DRY_RUN) {
    const sampleQuotes = DEFAULT_SYMBOLS.map(
      (sym) => twseMap.get(sym) ?? tpexMap.get(sym) ?? { symbol: sym, status: 'not_found' },
    );
    console.log('--- 預設追蹤台股/ETF 報價範例 ---');
    console.table(sampleQuotes);
    console.log('--- 台銀匯率範例 ---');
    console.table(fxRates);
    return;
  }

  const { db, FieldValue } = await initFirestoreAdmin();
  const trackedSymbols = await collectTrackedSymbols(db);
  console.log(`[WealthNote Sync] 追蹤標的共 ${trackedSymbols.length} 檔`);

  const writes = [];

  for (const sym of trackedSymbols) {
    const quote = twseMap.get(sym) ?? tpexMap.get(sym);
    if (!quote) continue;
    writes.push({
      ref: db.collection('marketPrices').doc(sym),
      data: {
        ...quote,
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  }

  for (const fx of fxRates) {
    writes.push({
      ref: db.collection('fxRates').doc(fx.pair),
      data: {
        ...fx,
        updatedAt: FieldValue.serverTimestamp(),
      },
    });
  }

  await commitInBatches(db, writes);
  console.log(`[WealthNote Sync] 同步完成，共寫入 ${writes.length} 筆文件。`);
}

main().catch((err) => {
  console.error('[WealthNote Sync] 執行失敗:', err);
  process.exit(1);
});
