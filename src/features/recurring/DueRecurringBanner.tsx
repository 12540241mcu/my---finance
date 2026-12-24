import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Repeat,
  Sparkles,
} from 'lucide-react';
import { cn } from '@/components/ui/cn';
import { formatMinorCurrency } from '@/domain/money';
import { collectDueRecurringOccurrences } from '@/domain/recurring';
import { getTodayIsoDate } from '@/lib/date';
import {
  useGenerateDueRecurring,
  useRecurringAutoGeneratePreference,
  useRecurringRules,
} from '@/services/recurring.service';

interface DueRecurringBannerProps {
  /** 是否顯示前往管理頁的捷徑連結（在管理頁本身可設為 false） */
  showManageLink?: boolean;
}

/**
 * 檢查到期且尚未產生之週期性收支：
 * - 若使用者開啟「自動入帳」偏好，進入頁面時自動執行一次冪等寫入並顯示結果。
 * - 若維持手動模式，顯示到期明細預覽與「一鍵全部入帳」按鈕。
 */
export function DueRecurringBanner({
  showManageLink = true,
}: DueRecurringBannerProps) {
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const { data: rules = [], isLoading } = useRecurringRules();
  const { autoGenerate } = useRecurringAutoGeneratePreference();
  const generateMutation = useGenerateDueRecurring();
  const { mutateAsync: generateDueAsync } = generateMutation;

  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const autoTriggeredKeyRef = useRef<string | null>(null);

  const dueSummary = useMemo(
    () => collectDueRecurringOccurrences(rules, todayIso),
    [rules, todayIso],
  );

  const dueRuleIds = useMemo(
    () => Array.from(new Set(dueSummary.items.map((item) => item.rule.id))),
    [dueSummary.items],
  );

  // 若啟用自動入帳，於載入完畢且有到期項目時自動執行一次冪等寫入
  useEffect(() => {
    if (isLoading || !autoGenerate || dueRuleIds.length === 0) return;
    const guardKey = `${todayIso}:${dueRuleIds.join(',')}:${dueSummary.totalCount}`;
    if (autoTriggeredKeyRef.current === guardKey) return;
    autoTriggeredKeyRef.current = guardKey;

    setErrorMsg(null);
    void generateDueAsync({ ruleIds: dueRuleIds, asOfDate: todayIso })
      .then((res) => {
        if (res.createdCount > 0) {
          setNotice(
            `已自動入帳 ${res.createdCount} 筆到期週期性收支（已更新上次產生日期）`,
          );
        }
      })
      .catch((err) => {
        setErrorMsg(
          err instanceof Error ? err.message : '自動入帳週期性收支失敗',
        );
      });
  }, [
    autoGenerate,
    dueRuleIds,
    dueSummary.totalCount,
    generateDueAsync,
    isLoading,
    todayIso,
  ]);

  const handleGenerateAll = async () => {
    if (dueRuleIds.length === 0) return;
    setErrorMsg(null);
    setNotice(null);
    try {
      const res = await generateMutation.mutateAsync({
        ruleIds: dueRuleIds,
        asOfDate: todayIso,
      });
      if (res.createdCount > 0) {
        setNotice(
          `已寫入 ${res.createdCount} 筆週期性收支至記帳明細${res.skippedCount > 0 ? `（略過 ${res.skippedCount} 筆已存在項目）` : ''}`,
        );
      } else {
        setNotice('所有到期項目皆已入帳，未重複產生');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '產生週期性收支失敗');
    }
  };

  if (dueSummary.totalCount === 0 && !notice && !errorMsg) {
    return null;
  }

  return (
    <section className="wn-card space-y-2.5 rounded-2xl border-neutral-300/90 p-4 dark:border-neutral-700">
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl bg-neutral-100 px-3 py-2 text-xs text-neutral-800 dark:bg-neutral-800 dark:text-neutral-200">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {notice}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 text-[11px] font-semibold text-neutral-500 hover:text-neutral-900 dark:hover:text-white"
          >
            關閉
          </button>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {dueSummary.totalCount > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950">
                <Repeat className="h-4 w-4" />
              </span>
              <div>
                <p className="text-xs font-bold text-neutral-950 dark:text-white">
                  有 {dueSummary.totalCount} 筆到期週期性收支待入帳
                </p>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  來自 {dueSummary.ruleCount} 條啟用規則（截至 {todayIso}）
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {showManageLink && (
                <Link
                  to="/recurring"
                  className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  管理規則
                </Link>
              )}
              <button
                type="button"
                disabled={generateMutation.isPending}
                onClick={() => void handleGenerateAll()}
                className="inline-flex items-center gap-1 rounded-xl bg-neutral-950 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-950 dark:hover:bg-neutral-200"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {generateMutation.isPending ? '入帳中...' : '一鍵全部入帳'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex w-full items-center justify-between rounded-xl bg-neutral-50 px-3 py-1.5 text-[11px] font-semibold text-neutral-600 hover:bg-neutral-100 dark:bg-neutral-800/60 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            <span>檢視待入帳明細（{dueSummary.totalCount} 筆）</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>

          {expanded && (
            <ul className="divide-y divide-neutral-100 rounded-xl border border-neutral-100 px-3 dark:divide-neutral-800 dark:border-neutral-800">
              {dueSummary.items.map((item) => {
                const signed =
                  item.rule.type === 'income'
                    ? item.rule.amountMinor
                    : -item.rule.amountMinor;
                return (
                  <li
                    key={item.deterministicTxId}
                    className="flex items-center justify-between gap-2 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-neutral-900 dark:text-white">
                        {item.rule.title}
                      </p>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        到期日：{item.dueDate}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 font-bold tabular-nums',
                        item.rule.type === 'income' ? 'text-gain' : 'text-loss',
                      )}
                    >
                      {formatMinorCurrency(signed, item.rule.currency, {
                        showSign: true,
                      })}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
