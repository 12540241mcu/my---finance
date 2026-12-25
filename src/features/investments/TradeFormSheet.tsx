import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Calculator, Trash2 } from 'lucide-react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { cn } from '@/components/ui/cn';
import { formatMinorCurrency, majorToMinor, minorToMajor } from '@/domain/money';
import { CURRENCY_OPTIONS } from '@/features/accounts/accountConstants';
import { getTodayIsoDate } from '@/lib/date';
import { useAccounts } from '@/services/accounts.service';
import {
  useCreateTrade,
  useDeleteTrade,
  useUpdateTrade,
  type TradeWriteInput,
} from '@/services/trades.service';
import type { CurrencyCode, Trade, TradeType } from '@/types/finance';

const TRADE_TYPE_OPTIONS: Array<{ value: TradeType; label: string }> = [
  { value: 'buy', label: '買進' },
  { value: 'sell', label: '賣出' },
  { value: 'cashDividend', label: '現金股利' },
  { value: 'stockDividend', label: '配股' },
  { value: 'split', label: '分割' },
];

interface TradeFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingTrade?: Trade | null;
}

export function TradeFormSheet({
  open,
  onOpenChange,
  editingTrade = null,
}: TradeFormSheetProps) {
  const { data: accounts = [] } = useAccounts();
  const createMutation = useCreateTrade();
  const updateMutation = useUpdateTrade();
  const deleteMutation = useDeleteTrade();

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived),
    [accounts],
  );
  const preferredInvestmentAccount = useMemo(
    () =>
      activeAccounts.find((a) => a.type === 'stock' || a.type === 'etf') ??
      activeAccounts[0] ??
      null,
    [activeAccounts],
  );

  const [type, setType] = useState<TradeType>('buy');
  const [accountId, setAccountId] = useState('');
  const [symbol, setSymbol] = useState('');
  const [symbolName, setSymbolName] = useState('');
  const [tradeDate, setTradeDate] = useState(getTodayIsoDate);
  const [currency, setCurrency] = useState<CurrencyCode>('TWD');
  const [quantityText, setQuantityText] = useState('');
  const [unitPriceText, setUnitPriceText] = useState('');
  const [grossText, setGrossText] = useState('');
  const [splitRatioText, setSplitRatioText] = useState('4');
  const [feeText, setFeeText] = useState('0');
  const [taxText, setTaxText] = useState('0');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);

    if (editingTrade) {
      setType(editingTrade.type);
      setAccountId(editingTrade.accountId);
      setSymbol(editingTrade.symbol);
      setSymbolName(editingTrade.symbolName ?? '');
      setTradeDate(editingTrade.tradeDate);
      setCurrency(editingTrade.currency);
      setFeeText(String(minorToMajor(editingTrade.feeMinor, editingTrade.currency)));
      setTaxText(String(minorToMajor(editingTrade.taxMinor, editingTrade.currency)));
      setNote(editingTrade.note ?? '');

      if (editingTrade.type === 'buy' || editingTrade.type === 'sell') {
        setQuantityText(String(editingTrade.quantity));
        setUnitPriceText(String(editingTrade.unitPrice));
        setGrossText(
          String(minorToMajor(editingTrade.grossAmountMinor, editingTrade.currency)),
        );
      } else if (editingTrade.type === 'cashDividend') {
        setQuantityText('');
        setUnitPriceText('');
        setGrossText(
          String(minorToMajor(editingTrade.grossAmountMinor, editingTrade.currency)),
        );
      } else if (editingTrade.type === 'stockDividend') {
        setQuantityText(String(editingTrade.quantity));
        setUnitPriceText('');
        setGrossText('');
      } else {
        setSplitRatioText(String(editingTrade.splitRatio));
        setQuantityText('');
        setUnitPriceText('');
        setGrossText('');
      }
      return;
    }

    setType('buy');
    setAccountId(preferredInvestmentAccount?.id ?? '');
    setSymbol('');
    setSymbolName('');
    setTradeDate(getTodayIsoDate());
    setCurrency(preferredInvestmentAccount?.currency ?? 'TWD');
    setQuantityText('');
    setUnitPriceText('');
    setGrossText('');
    setSplitRatioText('4');
    setFeeText('0');
    setTaxText('0');
    setNote('');
  }, [editingTrade, open, preferredInvestmentAccount]);

  // 買賣輸入股數與單價時自動試算成交價金
  const handleQtyOrPriceChange = (nextQty: string, nextPrice: string) => {
    setQuantityText(nextQty);
    setUnitPriceText(nextPrice);
    const q = Number(nextQty);
    const p = Number(nextPrice);
    if (Number.isFinite(q) && Number.isFinite(p) && q > 0 && p > 0) {
      const gross = currency === 'TWD' || currency === 'JPY'
        ? Math.round(q * p)
        : Number((q * p).toFixed(2));
      setGrossText(String(gross));
    }
  };

  // 台股公定手續費（0.1425%，低消 20 元）與證交稅（ETF 0.1% / 一般股票 0.3%）快速試算
  const handleEstimateTwFees = (isEtf: boolean) => {
    const gross = Number(grossText);
    if (!Number.isFinite(gross) || gross <= 0) return;
    const fee = Math.max(20, Math.floor(gross * 0.001425));
    const tax =
      type === 'sell' ? Math.floor(gross * (isEtf ? 0.001 : 0.003)) : 0;
    setFeeText(String(fee));
    setTaxText(String(tax));
  };

  const previewNetCashflowMinor = useMemo(() => {
    const gross = Number(grossText || '0');
    const fee = Number(feeText || '0');
    const tax = Number(taxText || '0');
    if (!Number.isFinite(gross) || !Number.isFinite(fee) || !Number.isFinite(tax)) {
      return null;
    }
    const grossMinor = majorToMinor(gross, currency);
    const feeMinor = majorToMinor(Math.max(0, fee), currency);
    const taxMinor = majorToMinor(Math.max(0, tax), currency);
    if (type === 'buy') return -(grossMinor + feeMinor + taxMinor);
    if (type === 'sell' || type === 'cashDividend') return grossMinor - feeMinor - taxMinor;
    return -(feeMinor + taxMinor);
  }, [currency, feeText, grossText, taxText, type]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!accountId) {
      setError('請先選擇證券或投資帳戶');
      return;
    }

    let normalizedSymbol = symbol.trim().toUpperCase();
    if (!normalizedSymbol) {
      setError('請輸入證券代號（例如 0050.TW、2330.TW）');
      return;
    }
    // 若使用者在 TWD 下直接輸入 4~6 碼台股純數字/ETF 代號（如 0050、2330、00878），自動補上 .TW
    if (currency === 'TWD' && /^\d{4,6}[A-Z]?$/.test(normalizedSymbol)) {
      normalizedSymbol = `${normalizedSymbol}.TW`;
    }

    const parsedFee = Number(feeText.trim() || '0');
    const parsedTax = Number(taxText.trim() || '0');
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || !Number.isFinite(parsedTax) || parsedTax < 0) {
      setError('手續費與稅費必須為大於等於 0 的數字');
      return;
    }

    const feeMinor = majorToMinor(parsedFee, currency);
    const taxMinor = majorToMinor(parsedTax, currency);

    let payload: TradeWriteInput;

    if (type === 'buy' || type === 'sell') {
      const qty = Number(quantityText.trim());
      const price = Number(unitPriceText.trim());
      const gross = Number(grossText.trim());
      if (!Number.isFinite(qty) || qty <= 0) {
        setError('股數必須大於 0');
        return;
      }
      if (!Number.isFinite(price) || price <= 0) {
        setError('成交單價必須大於 0');
        return;
      }
      if (!Number.isFinite(gross) || gross <= 0) {
        setError('成交價金必須大於 0');
        return;
      }
      payload = {
        type,
        accountId,
        symbol: normalizedSymbol,
        symbolName: symbolName.trim() || null,
        tradeDate,
        currency,
        quantity: qty,
        unitPrice: price,
        grossAmountMinor: majorToMinor(gross, currency),
        feeMinor,
        taxMinor,
        note: note.trim() || null,
      };
    } else if (type === 'cashDividend') {
      const gross = Number(grossText.trim());
      if (!Number.isFinite(gross) || gross <= 0) {
        setError('現金股利總額必須大於 0');
        return;
      }
      payload = {
        type: 'cashDividend',
        accountId,
        symbol: normalizedSymbol,
        symbolName: symbolName.trim() || null,
        tradeDate,
        currency,
        grossAmountMinor: majorToMinor(gross, currency),
        feeMinor,
        taxMinor,
        note: note.trim() || null,
      };
    } else if (type === 'stockDividend') {
      const qty = Number(quantityText.trim());
      if (!Number.isFinite(qty) || qty <= 0) {
        setError('配股股數必須大於 0');
        return;
      }
      payload = {
        type: 'stockDividend',
        accountId,
        symbol: normalizedSymbol,
        symbolName: symbolName.trim() || null,
        tradeDate,
        currency,
        quantity: qty,
        feeMinor,
        taxMinor,
        note: note.trim() || null,
      };
    } else {
      const ratio = Number(splitRatioText.trim());
      if (!Number.isFinite(ratio) || ratio <= 0) {
        setError('分割比例必須大於 0（例：1 拆 4 填 4）');
        return;
      }
      payload = {
        type: 'split',
        accountId,
        symbol: normalizedSymbol,
        symbolName: symbolName.trim() || null,
        tradeDate,
        currency,
        splitRatio: ratio,
        feeMinor,
        taxMinor,
        note: note.trim() || null,
      };
    }

    try {
      if (editingTrade) {
        await updateMutation.mutateAsync({ tradeId: editingTrade.id, input: payload });
      } else {
        await createMutation.mutateAsync(payload);
      }
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '儲存投資交易失敗');
    }
  };

  const handleDelete = async () => {
    if (!editingTrade) return;
    setError(null);
    try {
      await deleteMutation.mutateAsync(editingTrade.id);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '刪除交易失敗');
    }
  };

  const isBusy =
    createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editingTrade ? '編輯投資交易' : '新增投資交易'}
      description="所有平均成本、損益與 XIRR 皆依交易紀錄自動重算"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-5 gap-1 rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800">
          {TRADE_TYPE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              disabled={Boolean(editingTrade) && editingTrade?.type !== opt.value}
              onClick={() => {
                setType(opt.value);
                setError(null);
              }}
              className={cn(
                'rounded-lg py-1.5 text-[11px] font-semibold transition disabled:opacity-35',
                type === opt.value
                  ? 'bg-white text-neutral-900 shadow-2xs dark:bg-[#141414] dark:text-white'
                  : 'text-neutral-600 dark:text-neutral-400',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              證券代號 *
            </span>
            <input
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder="0052 / 0052.TW / 2330"
              maxLength={24}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm uppercase outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              名稱（選填）
            </span>
            <input
              type="text"
              value={symbolName}
              onChange={(e) => setSymbolName(e.target.value)}
              placeholder="元大台灣50 / 台積電"
              maxLength={80}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <label className="col-span-2 block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              所屬帳戶
            </span>
            <select
              value={accountId}
              onChange={(e) => {
                const nextId = e.target.value;
                setAccountId(nextId);
                const acc = activeAccounts.find((a) => a.id === nextId);
                if (acc) setCurrency(acc.currency);
              }}
              className="w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium outline-none dark:border-neutral-700 dark:bg-neutral-800"
            >
              {activeAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} ({acc.currency})
                </option>
              ))}
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              幣別
            </span>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-2.5 py-2 text-xs font-medium outline-none dark:border-neutral-700 dark:bg-neutral-800"
            >
              {CURRENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            交易／除息／分割日期
          </span>
          <input
            type="date"
            value={tradeDate}
            onChange={(e) => setTradeDate(e.target.value)}
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            required
          />
        </label>

        {(type === 'buy' || type === 'sell') && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  成交股數 *
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={quantityText}
                  onChange={(e) => handleQtyOrPriceChange(e.target.value, unitPriceText)}
                  placeholder="例如：1000 或零股 50"
                  className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
                  required
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                  成交單價（{currency}）*
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={unitPriceText}
                  onChange={(e) => handleQtyOrPriceChange(quantityText, e.target.value)}
                  placeholder="例如：192.55"
                  className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
                  required
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                成交價金（{currency}，不含手續費／稅）*
              </span>
              <input
                type="number"
                inputMode="decimal"
                step={currency === 'TWD' || currency === 'JPY' ? '1' : '0.01'}
                min="0"
                value={grossText}
                onChange={(e) => setGrossText(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold tabular-nums outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
                required
              />
            </label>

            {currency === 'TWD' && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleEstimateTwFees(false)}
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-[11px] font-medium text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  <Calculator className="h-3 w-3" />
                  試算台股公定費稅（稅 0.3%）
                </button>
                <button
                  type="button"
                  onClick={() => handleEstimateTwFees(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-[11px] font-medium text-neutral-600 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  <Calculator className="h-3 w-3" />
                  試算 ETF 費稅（稅 0.1%）
                </button>
              </div>
            )}
          </>
        )}

        {type === 'cashDividend' && (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              稅前現金股利總額（{currency}）*
            </span>
            <input
              type="number"
              inputMode="decimal"
              step={currency === 'TWD' ? '1' : '0.01'}
              min="0"
              value={grossText}
              onChange={(e) => setGrossText(e.target.value)}
              placeholder="例如：1500"
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-semibold outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>
        )}

        {type === 'stockDividend' && (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              配發股數（股）*
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={quantityText}
              onChange={(e) => setQuantityText(e.target.value)}
              placeholder="例如：100"
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>
        )}

        {type === 'split' && (
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              分割比例（新股數 ÷ 舊股數，例：1 拆 4 填 4；2 併 1 填 0.5）*
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="any"
              min="0"
              value={splitRatioText}
              onChange={(e) => setSplitRatioText(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {type === 'cashDividend' ? '匯費（選填）' : '手續費（可依折數修改）'}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step={currency === 'TWD' ? '1' : '0.01'}
              value={feeText}
              onChange={(e) => setFeeText(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              {type === 'cashDividend' ? '二代健保／稅費' : '證交稅'}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step={currency === 'TWD' ? '1' : '0.01'}
              value={taxText}
              onChange={(e) => setTaxText(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm tabular-nums outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>
        </div>

        {previewNetCashflowMinor !== null && (
          <div className="flex items-center justify-between rounded-xl bg-neutral-100 px-3.5 py-2.5 text-xs dark:bg-neutral-800">
            <span className="text-neutral-500 dark:text-neutral-400">
              對投資人實際淨現金流（供 XIRR 計算）
            </span>
            <span className="font-bold tabular-nums text-neutral-900 dark:text-white">
              {formatMinorCurrency(previewNetCashflowMinor, currency, { showSign: true })}
            </span>
          </div>
        )}

        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            備註（選填）
          </span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="例如：定期定額、領息再投入"
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm outline-none dark:border-neutral-700 dark:bg-neutral-800"
          />
        </label>

        <div className="flex items-center gap-2 pt-1">
          {editingTrade && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDelete()}
              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 px-3.5 py-2.5 text-sm font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/50"
            >
              <Trash2 className="h-4 w-4" />
              刪除
            </button>
          )}
          <button
            type="submit"
            disabled={isBusy}
            className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-sm font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-neutral-950"
          >
            {isBusy ? '儲存中...' : editingTrade ? '儲存修改' : '新增紀錄'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
