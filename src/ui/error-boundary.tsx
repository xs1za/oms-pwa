import { Component, type ReactNode } from "react";

type ErrorBoundaryState = { hasError: boolean };

export class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Error objects may include request URLs or user data. Do not log them.
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="app-main">
          <section className="state-card state-card--error" role="alert">
            <h1>Не удалось открыть раздел</h1>
            <p>Обновите страницу. Если ошибка повторяется, войдите в приложение ещё раз.</p>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
