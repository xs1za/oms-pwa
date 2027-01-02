import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { getAccessToken } from "../auth/session";
import { PublicOfferPage } from "../features/offers/PublicOfferPage";
import { RegisterPage } from "../features/auth/register/RegisterPage";
import { LoginPage } from "../features/auth/login/LoginPage";
import { PasswordResetPage } from "../features/auth/password-reset/PasswordResetPage";
import { ProfilePage } from "../features/auth/session/ProfilePage";
import { LogoutButton } from "../features/auth/logout/LogoutButton";
import { ErrorBoundary } from "../ui/error-boundary";
import { EmptyState } from "../ui/states/EmptyState";

const sections = [
  { to: "/", label: "Главная" },
  { to: "/login", label: "Вход" },
  { to: "/profile", label: "Профиль" },
  { to: "/shifts", label: "Смены" },
  { to: "/history", label: "История" },
  { to: "/channels", label: "Каналы" },
];

function AppLayout() {
  return (
    <div className="app-shell">
      <header className="app-header">
        <Link className="brand" to="/" aria-label="OMS, главная">
          OMS <span>Исполнитель</span>
        </Link>
        <div className="app-header-actions">
          <nav className="app-nav" aria-label="Основная навигация">
            {sections.map((section) => (
              <Link key={section.to} to={section.to}>
                {section.label}
              </Link>
            ))}
          </nav>
          <LogoutButton />
        </div>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}

function HomePage() {
  return (
    <section aria-labelledby="welcome-title">
      <p className="eyebrow">Кабинет исполнителя</p>
      <h1 id="welcome-title">Добро пожаловать</h1>
      <p className="lead">Выберите раздел, чтобы продолжить работу.</p>
    </section>
  );
}

function SectionPlaceholder({ title }: { title: string }) {
  return <EmptyState title={title} description="Раздел будет добавлен следующими задачами PWA." />;
}

function NotFoundPage() {
  return <EmptyState title="Страница не найдена" description="Проверьте адрес или вернитесь на главную." />;
}

function ProtectedRoute() {
  const location = useLocation();
  if (!getAccessToken()) {
    const next = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?next=${encodeURIComponent(next)}`} replace />;
  }
  return <Outlet />;
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Routes>
          <Route path="/shift-offers" element={<PublicOfferPage />} />
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="login" element={<LoginPage />} />
            <Route path="password-reset" element={<PasswordResetPage />} />
            <Route element={<ProtectedRoute />}>
              <Route path="profile" element={<ProfilePage />} />
              <Route path="shifts" element={<SectionPlaceholder title="Смены" />} />
              <Route path="history" element={<SectionPlaceholder title="История" />} />
              <Route path="channels" element={<SectionPlaceholder title="Каналы" />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
