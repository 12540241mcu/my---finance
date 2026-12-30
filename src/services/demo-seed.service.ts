import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentReference,
} from 'firebase/firestore';
import { useAuth } from '@/features/auth/AuthContext';
import {
  getTodayIsoDate,
  parseIsoDateUtcMs,
  shiftMonthKey,
  toBudgetKey,
  toMonthKey,
  toSnapshotDateKey,
} from '@/lib/date';
import { getFirebaseDb } from '@/lib/firebase';
import { firestorePaths } from '@/lib/firestore-paths';
import { listCategories } from '@/services/categories.service';
import type { Category, IsoDateString } from '@/types/finance';

/** 評測帳號清單（登入後若帳本尚無示範資料，首頁會顯示一鍵載入評測資料快捷提示） */
export const REVIEWER_EMAILS: ReadonlySet<string> = new Set([
  'willy117@gmail.com',
]);

export function isReviewerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return REVIEWER_EMAILS.has(email.trim().toLowerCase());
}

const MS_PER_DAY = 86_400_000;

function shiftIsoDateDays(baseIso: IsoDateString, deltaDays: number): IsoDateString {
  const ms = parseIsoDateUtcMs(baseIso) + deltaDays * MS_PER_DAY;
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function clampDayInMonth(monthKey: string, desiredDay: number, maxDay?: number): IsoDateString {
  const [y, m] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cap = maxDay != null ? Math.min(daysInMonth, maxDay) : daysInMonth;
  const safeDay = Math.min(Math.max(1, desiredDay), Math.max(1, cap));
  return `${monthKey}-${String(safeDay).padStart(2, '0')}`;
}

function pickCategoryId(
  categories: readonly Category[],
  kind: 'expense' | 'income',
  preferredName: string,
): string {
  const byName = categories.find(
    (c) => c.kind === kind && !c.isArchived && c.name === preferredName,
  );
  if (byName) return byName.id;
  const fallback = categories.find((c) => c.kind === kind && !c.isArchived);
  if (!fallback) {
    throw new Error(`找不到可用的${kind === 'expense' ? '支出' : '收入'}分類，請先重新整理頁面`);
  }
  return fallback.id;
}

/** 固定前綴 ID 清冊，確保重複載入冪等且清除時絕不誤刪使用者自建資料 */
const DEMO_ACCOUNT_IDS = [
  'demo_acc_bank',
  'demo_acc_broker',
  'demo_acc_usd',
  'demo_acc_cc',
] as const;

const DEMO_TX_IDS = [
  'demo_tx_prev_salary',
  'demo_tx_prev_rent',
  'demo_tx_prev_food_1',
  'demo_tx_prev_food_2',
  'demo_tx_prev_transport',
  'demo_tx_prev_fun',
  'demo_tx_cur_salary',
  'demo_tx_cur_rent',
  'demo_tx_cur_food_1',
  'demo_tx_cur_food_2',
  'demo_tx_cur_transport',
  'demo_tx_cur_fun',
  'demo_tx_cur_transfer',
] as const;

const DEMO_TRADE_IDS = [
  'demo_trade_0052_buy_1',
  'demo_trade_0052_buy_2',
  'demo_trade_0052_sell_1',
  'demo_trade_0052_div_1',
  'demo_trade_0050_buy_1',
  'demo_trade_00679b_buy_1',
] as const;

const DEMO_ASSET_IDS = ['demo_asset_insurance'] as const;
const DEMO_RULE_IDS = ['demo_rule_streaming', 'demo_rule_salary'] as const;

async function upsertDocRespectingTimestamps(
  ref: DocumentReference,
  payload: Record<string, unknown>,
): Promise<void> {
  const existing = await getDoc(ref);
  if (existing.exists()) {
    await updateDoc(ref, {
      ...payload,
      updatedAt: serverTimestamp(),
    });
  } else {
    await setDoc(ref, {
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
}

export interface SeedDemoResult {
  accountsCount: number;
  transactionsCount: number;
  tradesCount: number;
  snapshotsCount: number;
}

/**
 * 於登入者自己的 users/{uid} 空間建立完整且通過所有 firestore.rules 驗證的評測示範資料：
 * - 多幣別帳戶（銀行活存、台股證券戶、美金外幣戶、信用卡負債）
 * - 上月＋本月記帳交易（含支出／收入／轉帳，完整呈現上月對比與類別增減）
 * - 本月預算（飲食達 85% 警示、娛樂達 110% 超支提醒）
 * - 週期性收支規則（含 1 筆已到期待入帳項目，方便測試「一鍵全部入帳」）
 * - 0052.TW / 0050.TW / 00679B.TWO 投資交易（買進、部分賣出含稅費、現金股利）
 * - 手動估值資產、資產配置目標（總和 10000 bps）與 4 筆歷史淨值快照
 */
export async function seedDemoDataForUser(uid: string): Promise<SeedDemoResult> {
  const db = getFirebaseDb();
  const categories = await listCategories(uid);

  const catFood = pickCategoryId(categories, 'expense', '飲食');
  const catTransport = pickCategoryId(categories, 'expense', '交通');
  const catRent = pickCategoryId(categories, 'expense', '居住');
  const catFun = pickCategoryId(categories, 'expense', '娛樂');
  const catSalary = pickCategoryId(categories, 'income', '薪資');

  const todayIso = getTodayIsoDate();
  const curMonthKey = toMonthKey(todayIso);
  const prevMonthKey = shiftMonthKey(curMonthKey, -1);
  const todayDay = Number(todayIso.slice(8, 10)) || 15;

  // 1. 建立示範帳戶（4 個，嚴格符合 accounts 規則）
  const demoAccounts = [
    {
      id: 'demo_acc_bank',
      name: '示範・薪轉活存',
      institution: '玉山銀行',
      type: 'checking',
      currency: 'TWD',
      initialBalanceMinor: 165000,
      includeInNetWorth: true,
      horizon: 'short',
      assetClass: 'cash',
      sortOrder: 10,
      isArchived: false,
      note: '評測示範帳戶',
    },
    {
      id: 'demo_acc_broker',
      name: '示範・台股證券戶',
      institution: '元大證券',
      type: 'etf',
      currency: 'TWD',
      initialBalanceMinor: 35000,
      includeInNetWorth: true,
      horizon: 'long',
      assetClass: 'etf',
      sortOrder: 11,
      isArchived: false,
      note: '評測示範證券交割戶',
    },
    {
      id: 'demo_acc_usd',
      name: '示範・美金定存',
      institution: '國泰世華',
      type: 'foreign_currency',
      currency: 'USD',
      initialBalanceMinor: 250000, // US$2,500.00
      includeInNetWorth: true,
      horizon: 'medium',
      assetClass: 'fx',
      sortOrder: 12,
      isArchived: false,
      note: '評測示範外幣帳戶',
    },
    {
      id: 'demo_acc_cc',
      name: '示範・回饋信用卡',
      institution: '台新銀行',
      type: 'credit_card',
      currency: 'TWD',
      initialBalanceMinor: -6200,
      includeInNetWorth: true,
      horizon: 'short',
      assetClass: 'cash',
      sortOrder: 13,
      isArchived: false,
      note: '評測示範負債帳戶',
    },
  ];

  for (const acc of demoAccounts) {
    const { id, ...data } = acc;
    await upsertDocRespectingTimestamps(
      doc(db, firestorePaths.accountDoc(uid, id)),
      data,
    );
  }

  // 2. 建立上月與本月示範交易（涵蓋支出、收入、轉帳，且日期嚴格符合 date[0:7] == monthKey）
  const demoTransactions: Array<{ id: string; data: Record<string, unknown> }> = [
    // 上月交易
    {
      id: 'demo_tx_prev_salary',
      data: {
        type: 'income',
        amountMinor: 56000,
        currency: 'TWD',
        accountId: 'demo_acc_bank',
        categoryId: catSalary,
        date: clampDayInMonth(prevMonthKey, 5),
        monthKey: prevMonthKey,
        note: '上月薪資入帳',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_prev_rent',
      data: {
        type: 'expense',
        amountMinor: 14000,
        currency: 'TWD',
        accountId: 'demo_acc_bank',
        categoryId: catRent,
        date: clampDayInMonth(prevMonthKey, 5),
        monthKey: prevMonthKey,
        note: '上月房租',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_prev_food_1',
      data: {
        type: 'expense',
        amountMinor: 5200,
        currency: 'TWD',
        accountId: 'demo_acc_cc',
        categoryId: catFood,
        date: clampDayInMonth(prevMonthKey, 12),
        monthKey: prevMonthKey,
        note: '外食與超市採買',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_prev_food_2',
      data: {
        type: 'expense',
        amountMinor: 3800,
        currency: 'TWD',
        accountId: 'demo_acc_cc',
        categoryId: catFood,
        date: clampDayInMonth(prevMonthKey, 22),
        monthKey: prevMonthKey,
        note: '月底聚餐',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_prev_transport',
      data: {
        type: 'expense',
        amountMinor: 2400,
        currency: 'TWD',
        accountId: 'demo_acc_bank',
        categoryId: catTransport,
        date: clampDayInMonth(prevMonthKey, 15),
        monthKey: prevMonthKey,
        note: 'TPASS 通勤月票與油資',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_prev_fun',
      data: {
        type: 'expense',
        amountMinor: 2800,
        currency: 'TWD',
        accountId: 'demo_acc_cc',
        categoryId: catFun,
        date: clampDayInMonth(prevMonthKey, 19),
        monthKey: prevMonthKey,
        note: '電影與展覽門票',
        tags: ['示範資料'],
      },
    },
    // 本月交易（飲食 10,200 / 12,000 = 85% 警示；娛樂 4,400 / 4,000 = 110% 超支）
    {
      id: 'demo_tx_cur_salary',
      data: {
        type: 'income',
        amountMinor: 60000,
        currency: 'TWD',
        accountId: 'demo_acc_bank',
        categoryId: catSalary,
        date: clampDayInMonth(curMonthKey, 5, todayDay),
        monthKey: curMonthKey,
        note: '本月薪資入帳',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_cur_rent',
      data: {
        type: 'expense',
        amountMinor: 14000,
        currency: 'TWD',
        accountId: 'demo_acc_bank',
        categoryId: catRent,
        date: clampDayInMonth(curMonthKey, 5, todayDay),
        monthKey: curMonthKey,
        note: '本月房租',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_cur_food_1',
      data: {
        type: 'expense',
        amountMinor: 6200,
        currency: 'TWD',
        accountId: 'demo_acc_cc',
        categoryId: catFood,
        date: clampDayInMonth(curMonthKey, 8, todayDay),
        monthKey: curMonthKey,
        note: '日常餐飲與咖啡',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_cur_food_2',
      data: {
        type: 'expense',
        amountMinor: 4000,
        currency: 'TWD',
        accountId: 'demo_acc_cc',
        categoryId: catFood,
        date: clampDayInMonth(curMonthKey, 16, todayDay),
        monthKey: curMonthKey,
        note: '週末聚餐與生鮮採購',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_cur_transport',
      data: {
        type: 'expense',
        amountMinor: 1800,
        currency: 'TWD',
        accountId: 'demo_acc_bank',
        categoryId: catTransport,
        date: clampDayInMonth(curMonthKey, 10, todayDay),
        monthKey: curMonthKey,
        note: '高鐵與捷運儲值',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_cur_fun',
      data: {
        type: 'expense',
        amountMinor: 4400,
        currency: 'TWD',
        accountId: 'demo_acc_cc',
        categoryId: catFun,
        date: clampDayInMonth(curMonthKey, 14, todayDay),
        monthKey: curMonthKey,
        note: '演唱會門票與影音訂閱',
        tags: ['示範資料'],
      },
    },
    {
      id: 'demo_tx_cur_transfer',
      data: {
        type: 'transfer',
        amountMinor: 10000,
        currency: 'TWD',
        accountId: 'demo_acc_bank',
        toAccountId: 'demo_acc_cc',
        toAmountMinor: null,
        feeMinor: 0,
        date: clampDayInMonth(curMonthKey, 12, todayDay),
        monthKey: curMonthKey,
        note: '繳納信用卡卡費（不計入月收支）',
        tags: ['示範資料'],
      },
    },
  ];

  for (const tx of demoTransactions) {
    await upsertDocRespectingTimestamps(
      doc(db, firestorePaths.transactionDoc(uid, tx.id)),
      tx.data,
    );
  }

  // 3. 建立本月預算（總預算 38,000，已花 30,400 = 80.0% 警示；飲食 85% 警示；娛樂 110% 超支）
  const curBudgetKey = toBudgetKey(curMonthKey);
  const categoryBudgets: Record<string, number> = {
    [catFood]: 12000,
    [catFun]: 4000,
    [catTransport]: 3000,
    [catRent]: 15000,
  };
  await upsertDocRespectingTimestamps(
    doc(db, firestorePaths.budgetDoc(uid, curBudgetKey)),
    {
      budgetKey: curBudgetKey,
      monthKey: curMonthKey,
      currency: 'TWD',
      totalBudgetMinor: 38000,
      categoryBudgets,
    },
  );
  await upsertDocRespectingTimestamps(
    doc(db, firestorePaths.budgetDefault(uid)),
    {
      budgetKey: 'default',
      monthKey: null,
      currency: 'TWD',
      totalBudgetMinor: 38000,
      categoryBudgets,
    },
  );

  // 4. 建立週期性收支規則（其中 1 條設為本月 1 日到期未產生，方便測試「一鍵全部入帳」）
  const curMonthStart = `${curMonthKey}-01`;
  await upsertDocRespectingTimestamps(
    doc(db, firestorePaths.recurringRuleDoc(uid, 'demo_rule_streaming')),
    {
      title: '示範・雲端與串流訂閱',
      type: 'expense',
      amountMinor: 390,
      currency: 'TWD',
      categoryId: catFun,
      accountId: 'demo_acc_cc',
      frequency: 'monthly',
      dayOfMonth: 1,
      dayOfWeek: null,
      startDate: curMonthStart,
      endDate: null,
      isActive: true,
      lastGeneratedDate: null,
      note: '點擊一鍵全部入帳可實測冪等寫入',
    },
  );
  await upsertDocRespectingTimestamps(
    doc(db, firestorePaths.recurringRuleDoc(uid, 'demo_rule_salary')),
    {
      title: '示範・每月固定薪資',
      type: 'income',
      amountMinor: 60000,
      currency: 'TWD',
      categoryId: catSalary,
      accountId: 'demo_acc_bank',
      frequency: 'monthly',
      dayOfMonth: 5,
      dayOfWeek: null,
      startDate: `${prevMonthKey}-01`,
      endDate: null,
      isActive: true,
      lastGeneratedDate: clampDayInMonth(curMonthKey, 5, todayDay),
      note: '每月固定薪資入帳規則',
    },
  );

  // 5. 建立投資交易紀錄（0052.TW 買賣配息完整週期 + 0050.TW + 00679B.TWO）
  const dBuy1 = shiftIsoDateDays(todayIso, -260);
  const dBuy2 = shiftIsoDateDays(todayIso, -140);
  const dDiv1 = shiftIsoDateDays(todayIso, -95);
  const dSell1 = shiftIsoDateDays(todayIso, -45);

  const demoTrades: Array<{ id: string; data: Record<string, unknown> }> = [
    {
      id: 'demo_trade_0052_buy_1',
      data: {
        type: 'buy',
        accountId: 'demo_acc_broker',
        symbol: '0052.TW',
        symbolName: '富邦科技',
        tradeDate: dBuy1,
        currency: 'TWD',
        quantity: 2000,
        unitPrice: 42.5,
        grossAmountMinor: 85000,
        feeMinor: 121,
        taxMinor: 0,
        netCashflowMinor: -85121,
        note: '示範第一批買進',
      },
    },
    {
      id: 'demo_trade_0052_buy_2',
      data: {
        type: 'buy',
        accountId: 'demo_acc_broker',
        symbol: '0052.TW',
        symbolName: '富邦科技',
        tradeDate: dBuy2,
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 46.8,
        grossAmountMinor: 46800,
        feeMinor: 66,
        taxMinor: 0,
        netCashflowMinor: -46866,
        note: '示範定期加碼',
      },
    },
    {
      id: 'demo_trade_0052_div_1',
      data: {
        type: 'cashDividend',
        accountId: 'demo_acc_broker',
        symbol: '0052.TW',
        symbolName: '富邦科技',
        tradeDate: dDiv1,
        currency: 'TWD',
        grossAmountMinor: 3600,
        feeMinor: 10,
        taxMinor: 0,
        netCashflowMinor: 3590,
        note: '示範年度現金股利',
      },
    },
    {
      id: 'demo_trade_0052_sell_1',
      data: {
        type: 'sell',
        accountId: 'demo_acc_broker',
        symbol: '0052.TW',
        symbolName: '富邦科技',
        tradeDate: dSell1,
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 50.2,
        grossAmountMinor: 50200,
        feeMinor: 71,
        taxMinor: 50,
        netCashflowMinor: 50079,
        note: '示範部分獲利了結（含手續費與 0.1% ETF 證交稅）',
      },
    },
    {
      id: 'demo_trade_0050_buy_1',
      data: {
        type: 'buy',
        accountId: 'demo_acc_broker',
        symbol: '0050.TW',
        symbolName: '元大台灣50',
        tradeDate: shiftIsoDateDays(todayIso, -180),
        currency: 'TWD',
        quantity: 1000,
        unitPrice: 48.0,
        grossAmountMinor: 48000,
        feeMinor: 68,
        taxMinor: 0,
        netCashflowMinor: -48068,
        note: '示範市值型核心部位',
      },
    },
    {
      id: 'demo_trade_00679b_buy_1',
      data: {
        type: 'buy',
        accountId: 'demo_acc_broker',
        symbol: '00679B.TWO',
        symbolName: '元大美債20年',
        tradeDate: shiftIsoDateDays(todayIso, -120),
        currency: 'TWD',
        quantity: 2000,
        unitPrice: 29.5,
        grossAmountMinor: 59000,
        feeMinor: 84,
        taxMinor: 0,
        netCashflowMinor: -59084,
        note: '示範上櫃債券 ETF（測試 .TWO 代號正規化）',
      },
    },
  ];

  for (const trade of demoTrades) {
    await upsertDocRespectingTimestamps(
      doc(db, firestorePaths.tradeDoc(uid, trade.id)),
      trade.data,
    );
  }

  // 6. 建立手動估值資產（儲蓄險）
  await upsertDocRespectingTimestamps(
    doc(db, firestorePaths.assetDoc(uid, 'demo_asset_insurance')),
    {
      name: '示範・儲蓄險解約金',
      assetClass: 'other',
      currency: 'TWD',
      valuationMinor: 120000,
      valuationDate: todayIso,
      includeInNetWorth: true,
      horizon: 'long',
      isArchived: false,
      note: '手動估值示範資產',
    },
  );

  // 7. 建立資產配置目標（總和嚴格等於 10000 bps = 100%）
  await upsertDocRespectingTimestamps(
    doc(db, firestorePaths.allocationTargetDefault(uid)),
    {
      items: [
        { assetClass: 'etf', label: 'ETF', targetBps: 4500 },
        { assetClass: 'cash', label: '現金與存款', targetBps: 2500 },
        { assetClass: 'fx', label: '外幣', targetBps: 1500 },
        { assetClass: 'other', label: '其他資產', targetBps: 1500 },
      ],
      totalBps: 10000,
      rebalanceThresholdBps: 500,
    },
  );

  // 8. 建立 4 筆歷史淨值快照（嚴格早於今日，供首頁上月對比與淨值走勢圖展示）
  const snapshotOffsets = [
    { daysAgo: 60, assets: 560000, liabilities: 15000 },
    { daysAgo: 30, assets: 595000, liabilities: 12000 },
    { daysAgo: 14, assets: 622000, liabilities: 9500 },
    { daysAgo: 5, assets: 645000, liabilities: 8000 },
  ];

  for (const item of snapshotOffsets) {
    const snapDate = shiftIsoDateDays(todayIso, -item.daysAgo);
    const dateKey = toSnapshotDateKey(snapDate);
    await upsertDocRespectingTimestamps(
      doc(db, firestorePaths.snapshotDoc(uid, dateKey)),
      {
        dateKey,
        date: snapDate,
        totalAssetsTwd: item.assets,
        totalLiabilitiesTwd: item.liabilities,
        netWorthTwd: item.assets - item.liabilities,
        byAssetClassTwd: {
          cash: Math.round(item.assets * 0.35),
          etf: Math.round(item.assets * 0.35),
          fx: Math.round(item.assets * 0.12),
          other: Math.round(item.assets * 0.18),
        },
        fxRateDate: snapDate,
        marketPriceDate: snapDate,
      },
    );
  }

  return {
    accountsCount: demoAccounts.length,
    transactionsCount: demoTransactions.length,
    tradesCount: demoTrades.length,
    snapshotsCount: snapshotOffsets.length,
  };
}

/**
 * 僅清除由 demo_* 建立的示範文件，絕不影響使用者自行新增的真實資料。
 */
export async function clearDemoDataForUser(uid: string): Promise<void> {
  const db = getFirebaseDb();
  const batch = writeBatch(db);

  for (const id of DEMO_ACCOUNT_IDS) {
    batch.delete(doc(db, firestorePaths.accountDoc(uid, id)));
  }
  for (const id of DEMO_TX_IDS) {
    batch.delete(doc(db, firestorePaths.transactionDoc(uid, id)));
  }
  for (const id of DEMO_TRADE_IDS) {
    batch.delete(doc(db, firestorePaths.tradeDoc(uid, id)));
  }
  for (const id of DEMO_ASSET_IDS) {
    batch.delete(doc(db, firestorePaths.assetDoc(uid, id)));
  }
  for (const id of DEMO_RULE_IDS) {
    batch.delete(doc(db, firestorePaths.recurringRuleDoc(uid, id)));
  }

  await batch.commit();

  // 一併清理可能已由示範週期規則產生的當月交易
  const todayIso = getTodayIsoDate();
  const curMonthKey = toMonthKey(todayIso);
  const generatedDemoTxId = `rec_demo_rule_streaming_${curMonthKey.replace('-', '')}01`;
  await deleteDoc(
    doc(db, firestorePaths.transactionDoc(uid, generatedDemoTxId)),
  ).catch(() => {});
}

export function useSeedDemoData() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => seedDemoDataForUser(user!.uid),
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}

export function useClearDemoData() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => clearDemoDataForUser(user!.uid),
    onSuccess: () => {
      void queryClient.invalidateQueries();
    },
  });
}
