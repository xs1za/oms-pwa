import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { prepareSession } from "./app/bootstrap";
import { AppProviders } from "./app/providers";
import { startSessionRefreshScheduler } from "./features/auth/session/refreshScheduler";
import { isPublicOfferPath } from "./features/offers/publicOfferUrl";
import "./ui/tokens.css";

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Application root element is missing");
}

function renderApplication(container: HTMLElement): void {
  createRoot(container).render(
    <StrictMode>
      <AppProviders>
        <App />
      </AppProviders>
    </StrictMode>,
  );
}

if (isPublicOfferPath(window.location.pathname)) {
  renderApplication(rootElement);
} else {
  void prepareSession().finally(() => {
    startSessionRefreshScheduler();
    renderApplication(rootElement);
  });
}
