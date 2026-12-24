import type {
  AccountType,
  AssetClass,
  AssetHorizon,
  CurrencyCode,
} from '@/types/finance';

export const ACCOUNT_TYPE_OPTIONS: Array<{
  value: AccountType;
  label: string;
  defaultAssetClass: AssetClass;
  defaultHorizon: AssetHorizon;
}> = [
  { value: 'cash', label: '現金', defaultAssetClass: 'cash', defaultHorizon: 'short' },
  { value: 'checking', label: '活存／薪轉', defaultAssetClass: 'cash', defaultHorizon: 'short' },
  { value: 'savings', label: '高利活存', defaultAssetClass: 'cash', defaultHorizon: 'short' },
  { value: 'fixed_deposit', label: '定存', defaultAssetClass: 'cash', defaultHorizon: 'medium' },
  { value: 'foreign_currency', label: '外幣帳戶', defaultAssetClass: 'fx', defaultHorizon: 'medium' },
  { value: 'stock', label: '台股／證券戶', defaultAssetClass: 'tw_equity', defaultHorizon: 'long' },
  { value: 'etf', label: 'ETF 帳戶', defaultAssetClass: 'etf', defaultHorizon: 'long' },
  { value: 'fund', label: '基金帳戶', defaultAssetClass: 'fund', defaultHorizon: 'long' },
  { value: 'credit_card', label: '信用卡', defaultAssetClass: 'cash', defaultHorizon: 'short' },
  { value: 'loan', label: '貸款／負債', defaultAssetClass: 'other', defaultHorizon: 'long' },
  { value: 'other_asset', label: '其他資產', defaultAssetClass: 'other', defaultHorizon: 'medium' },
  { value: 'other_liability', label: '其他負債', defaultAssetClass: 'other', defaultHorizon: 'medium' },
];

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = Object.fromEntries(
  ACCOUNT_TYPE_OPTIONS.map((item) => [item.value, item.label]),
) as Record<AccountType, string>;

export const HORIZON_OPTIONS: Array<{ value: AssetHorizon; label: string }> = [
  { value: 'short', label: '短期' },
  { value: 'medium', label: '中期' },
  { value: 'long', label: '長期' },
];

export const HORIZON_LABELS: Record<AssetHorizon, string> = {
  short: '短期',
  medium: '中期',
  long: '長期',
};

export const ASSET_CLASS_OPTIONS: Array<{ value: AssetClass; label: string }> = [
  { value: 'cash', label: '現金與存款' },
  { value: 'tw_equity', label: '台股' },
  { value: 'us_equity', label: '美股／海外股' },
  { value: 'etf', label: 'ETF' },
  { value: 'bond', label: '債券' },
  { value: 'fund', label: '基金' },
  { value: 'fx', label: '外幣' },
  { value: 'real_estate', label: '不動產' },
  { value: 'other', label: '其他' },
];

export const CURRENCY_OPTIONS: Array<{ value: CurrencyCode; label: string }> = [
  { value: 'TWD', label: 'TWD 新台幣' },
  { value: 'USD', label: 'USD 美元' },
  { value: 'JPY', label: 'JPY 日圓' },
  { value: 'EUR', label: 'EUR 歐元' },
  { value: 'HKD', label: 'HKD 港幣' },
  { value: 'GBP', label: 'GBP 英鎊' },
  { value: 'CNY', label: 'CNY 人民幣' },
];
