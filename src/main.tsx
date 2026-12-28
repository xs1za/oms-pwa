import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { prepareSession } from "./app/bootstrap";
import { AppProviders } from "./app/providers";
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

void prepareSession().finally(() => renderApplication(rootElement));
