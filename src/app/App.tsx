import { BrowserRouter, Link, Outlet, Route, Routes } from "react-router-dom";
import { ErrorBoundary } from "../ui/error-boundary";
import { EmptyState } from "../ui/states/EmptyState";
import { PublicOfferPage } from "../features/offers/PublicOfferPage";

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
        <nav className="app-nav" aria-label="Основная навигация">
          {sections.map((section) => (
            <Link key={section.to} to={section.to}>
              {section.label}
            </Link>
          ))}
        </nav>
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

function LoginPlaceholder() {
  return <EmptyState title="Вход" description="Экран входа будет добавлен следующей задачей." />;
}

function SectionPlaceholder({ title }: { title: string }) {
  return <EmptyState title={title} description="Раздел будет добавлен следующими задачами PWA." />;
}

function NotFoundPage() {
  return <EmptyState title="Страница не найдена" description="Проверьте адрес или вернитесь на главную." />;
}

export function App() {
  return (
    <BrowserRouter>
      <ErrorBoundary>
        <Routes>
          <Route path="/shift-offers" element={<PublicOfferPage />} />
          <Route element={<AppLayout />}>
            <Route index element={<HomePage />} />
            <Route path="login" element={<LoginPlaceholder />} />
            <Route path="profile" element={<SectionPlaceholder title="Профиль" />} />
            <Route path="shifts" element={<SectionPlaceholder title="Смены" />} />
            <Route path="history" element={<SectionPlaceholder title="История" />} />
            <Route path="channels" element={<SectionPlaceholder title="Каналы" />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </ErrorBoundary>
    </BrowserRouter>
  );
}
