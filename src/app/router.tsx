import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from '@/components/layout/AppShell';
import { AssetsPage } from '@/features/accounts/AssetsPage';
import { useAuth } from '@/features/auth/AuthContext';
import { LoginPage } from '@/features/auth/LoginPage';
import { CategoriesPage } from '@/features/categories/CategoriesPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { InvestmentsPage } from '@/features/investments/InvestmentsPage';
import { RecurringRulesPage } from '@/features/recurring/RecurringRulesPage';
import { MorePage } from '@/features/settings/MorePage';
import { TransactionsPage } from '@/features/transactions/TransactionsPage';

function AuthenticatedRoutes() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fafafa] dark:bg-[#0a0a0a]">
        <div className="space-y-2.5 text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-neutral-200 border-t-neutral-950 dark:border-neutral-800 dark:border-t-white" />
          <p className="text-xs tracking-wide text-neutral-500 dark:text-neutral-400">
            載入 WealthNote...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/transactions" element={<TransactionsPage />} />
        <Route path="/assets" element={<AssetsPage />} />
        <Route path="/investments" element={<InvestmentsPage />} />
        <Route path="/more" element={<MorePage />} />
        <Route path="/categories" element={<CategoriesPage />} />
        <Route path="/recurring" element={<RecurringRulesPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function AppRouter() {
  return (
    <HashRouter>
      <AuthenticatedRoutes />
    </HashRouter>
  );
}
