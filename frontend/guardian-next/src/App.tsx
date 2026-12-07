import { Navigate, Outlet, Route, Routes } from "react-router-dom";
import AdminPage from "@/app/(app)/admin/page";
import AnalyticsPage from "@/app/(app)/analytics/page";
import AnalyzePage from "@/app/(app)/analyze/page";
import LedgerPage from "@/app/(app)/ledger/page";
import ReviewPage from "@/app/(app)/review/page";
import SourcesPage from "@/app/(app)/sources/page";
import MenuPage from "@/app/(marketing)/menu/page";
import DemoRedirect from "@/app/demo/page";
import LoginPage from "@/app/login/page";
import HomePage from "@/app/page";
import RegisterPage from "@/app/register/page";
import AuthGuard from "@/components/AuthGuard";
import Shell from "@/components/Shell";

function ProtectedAppLayout() {
  return (
    <AuthGuard>
      <Shell>
        <Outlet />
      </Shell>
    </AuthGuard>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/menu" element={<MenuPage />} />
      <Route path="/demo" element={<DemoRedirect />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />

      <Route element={<ProtectedAppLayout />}>
        <Route path="/analyze" element={<AnalyzePage />} />
        <Route path="/review" element={<ReviewPage />} />
        <Route path="/sources" element={<SourcesPage />} />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/ledger" element={<LedgerPage />} />
        <Route path="/analytics" element={<AnalyticsPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

