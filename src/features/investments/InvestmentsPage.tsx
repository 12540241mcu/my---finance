export function InvestmentsPage() {
  return (
    <section className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center dark:border-slate-700 dark:bg-slate-900">
      <h1 className="text-base font-bold text-slate-900 dark:text-white">
        投資績效與持股（F5）
      </h1>
      <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        將於 Sprint 5 實作：台股／ETF 買賣、現金股利、配股、分割紀錄、平均成本法與 XIRR 計算公式展開，以及 GitHub Actions 每日收盤價自動同步。
      </p>
    </section>
  );
}
