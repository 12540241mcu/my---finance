import { useEffect, useState, type FormEvent } from 'react';
import { ModalSheet } from '@/components/ui/ModalSheet';
import { majorToMinor, minorToMajor } from '@/domain/money';
import {
  ACCOUNT_TYPE_OPTIONS,
  ASSET_CLASS_OPTIONS,
  CURRENCY_OPTIONS,
  HORIZON_OPTIONS,
} from '@/features/accounts/accountConstants';
import type { AccountFormInput } from '@/services/accounts.service';
import type {
  Account,
  AccountType,
  AssetClass,
  AssetHorizon,
  CurrencyCode,
} from '@/types/finance';

interface AccountFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingAccount: Account | null;
  onSubmit: (input: AccountFormInput) => Promise<void>;
  isSubmitting: boolean;
}

export function AccountFormSheet({
  open,
  onOpenChange,
  editingAccount,
  onSubmit,
  isSubmitting,
}: AccountFormSheetProps) {
  const [name, setName] = useState('');
  const [institution, setInstitution] = useState('');
  const [type, setType] = useState<AccountType>('checking');
  const [currency, setCurrency] = useState<CurrencyCode>('TWD');
  const [initialBalanceText, setInitialBalanceText] = useState('0');
  const [includeInNetWorth, setIncludeInNetWorth] = useState(true);
  const [horizon, setHorizon] = useState<AssetHorizon>('short');
  const [assetClass, setAssetClass] = useState<AssetClass>('cash');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    if (editingAccount) {
      setName(editingAccount.name);
      setInstitution(editingAccount.institution ?? '');
      setType(editingAccount.type);
      setCurrency(editingAccount.currency);
      setInitialBalanceText(
        String(minorToMajor(editingAccount.initialBalanceMinor, editingAccount.currency)),
      );
      setIncludeInNetWorth(editingAccount.includeInNetWorth);
      setHorizon(editingAccount.horizon);
      setAssetClass(editingAccount.assetClass);
      setNote(editingAccount.note ?? '');
    } else {
      setName('');
      setInstitution('');
      setType('checking');
      setCurrency('TWD');
      setInitialBalanceText('0');
      setIncludeInNetWorth(true);
      setHorizon('short');
      setAssetClass('cash');
      setNote('');
    }
  }, [editingAccount, open]);

  const handleTypeChange = (nextType: AccountType) => {
    setType(nextType);
    if (!editingAccount) {
      const preset = ACCOUNT_TYPE_OPTIONS.find((item) => item.value === nextType);
      if (preset) {
        setAssetClass(preset.defaultAssetClass);
        setHorizon(preset.defaultHorizon);
      }
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('請輸入帳戶名稱');
      return;
    }

    const parsedBalance = Number(initialBalanceText.trim() || '0');
    if (!Number.isFinite(parsedBalance)) {
      setFormError('期初餘額必須是有效數字');
      return;
    }

    try {
      await onSubmit({
        name: trimmedName,
        institution: institution.trim() || null,
        type,
        currency,
        initialBalanceMinor: majorToMinor(parsedBalance, currency),
        includeInNetWorth,
        horizon,
        assetClass,
        note: note.trim() || null,
      });
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '儲存帳戶失敗');
    }
  };

  return (
    <ModalSheet
      open={open}
      onOpenChange={onOpenChange}
      title={editingAccount ? '編輯帳戶' : '新增帳戶'}
      description="信用卡或貸款若已有未繳金額，期初餘額可填寫負數（例如 -5000）"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {formError && (
          <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              帳戶名稱 *
            </span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              placeholder="例如：玉山薪轉、元大證券"
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              金融機構（選填）
            </span>
            <input
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              maxLength={60}
              placeholder="例如：玉山銀行、國泰世華"
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              帳戶類型
            </span>
            <select
              value={type}
              onChange={(e) => handleTypeChange(e.target.value as AccountType)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            >
              {ACCOUNT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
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
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            >
              {CURRENCY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              期初餘額（{currency}）
            </span>
            <input
              type="number"
              inputMode="decimal"
              step={currency === 'TWD' || currency === 'JPY' ? '1' : '0.01'}
              value={initialBalanceText}
              onChange={(e) => setInitialBalanceText(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
              配置資產類別
            </span>
            <select
              value={assetClass}
              onChange={(e) => setAssetClass(e.target.value as AssetClass)}
              className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
            >
              {ASSET_CLASS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            資金期間標記
          </span>
          <div className="grid grid-cols-3 gap-2">
            {HORIZON_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setHorizon(opt.value)}
                className={
                  horizon === opt.value
                    ? 'rounded-xl bg-neutral-950 py-2 text-xs font-semibold text-white dark:bg-white dark:text-neutral-950'
                    : 'rounded-xl border border-neutral-200 py-2 text-xs font-medium text-neutral-600 dark:border-neutral-700 dark:text-neutral-300'
                }
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between rounded-xl border border-neutral-200 px-3.5 py-2.5 dark:border-neutral-800">
          <div>
            <p className="text-sm font-medium text-neutral-900 dark:text-white">
              計入總淨資產
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              關閉後不計入首頁淨資產與配置比例（如代管款項）
            </p>
          </div>
          <input
            type="checkbox"
            checked={includeInNetWorth}
            onChange={(e) => setIncludeInNetWorth(e.target.checked)}
            className="h-4 w-4 accent-neutral-950 dark:accent-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
            備註（選填）
          </span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={300}
            placeholder="例如：活存利率 1.5%、交割扣款戶"
            className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2.5 text-sm outline-none focus:border-neutral-950 dark:focus:border-white dark:border-neutral-700 dark:bg-neutral-800"
          />
        </label>

        <div className="flex gap-2 pt-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="flex-1 rounded-xl border border-neutral-200 py-2.5 text-sm font-medium text-neutral-700 dark:border-neutral-700 dark:text-neutral-200"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="flex-1 rounded-xl bg-neutral-950 py-2.5 text-sm font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-neutral-950"
          >
            {isSubmitting ? '儲存中...' : editingAccount ? '儲存變更' : '建立帳戶'}
          </button>
        </div>
      </form>
    </ModalSheet>
  );
}
