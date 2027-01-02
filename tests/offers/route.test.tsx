import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { App } from "../../src/app/App";
import { AppProviders } from "../../src/app/providers";
import { publicOfferTokenStorageKey } from "../../src/features/offers/publicOfferUrl";
import { server } from "../mocks/server";

const apiOrigin = "https://api.oms.test";
const capabilityToken = "route-capability-token";
const trackingToken = "route-tracking-token";

function installOfferHandlers() {
  let viewedCalls = 0;
  let confirmCalls = 0;
  server.use(
    http.get(`${apiOrigin}/v1/shift-offers/:token`, () =>
      HttpResponse.json({
        offer: { id: "offer-1", status: "sent", expires_at: "2026-12-24T18:00:00Z" },
        shift: {
          starts_at: "2026-12-25T09:00:00Z",
          ends_at: "2026-12-25T17:00:00Z",
          timezone: "Europe/Moscow",
          client: { name: "Клиент", object_name: "Объект" },
          location: { address: "ул. Пример, 1", city: "Москва", country_code: "RU" },
          pay: { rate: "400.00", currency: "RUB", unit: "hour", total: "3200.00" },
          on_site_contact: "SECRET-CONTACT",
        },
        available: true,
        reason: null,
      }),
    ),
    http.post(`${apiOrigin}/v1/shift-offers/:token/viewed`, () => {
      viewedCalls += 1;
      return HttpResponse.json({
        status: "logged",
        offerStatus: "viewed",
        shiftStatus: "A20_SOURCING",
        available: true,
        reason: null,
      });
    }),
    http.post(`${apiOrigin}/v1/offer-links/:token/confirm`, () => {
      confirmCalls += 1;
      return HttpResponse.json({ confirmed: true });
    }),
  );
  return {
    get viewedCalls() {
      return viewedCalls;
    },
    get confirmCalls() {
      return confirmCalls;
    },
  };
}

describe("public offer route", () => {
  afterEach(() => {
    cleanup();
    window.sessionStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it.each(["/shift-offers", "/shift-offers/"])(
    "renders the public page at %s without authentication redirect",
    async (path) => {
      const calls = installOfferHandlers();
      window.history.replaceState({}, "", `${path}?track=${trackingToken}#/v1/shift-offers/${capabilityToken}`);

      render(
        <AppProviders>
          <App />
        </AppProviders>,
      );

      expect(await screen.findByRole("heading", { name: "Оффер на смену" })).toBeInTheDocument();
      await waitFor(() => {
        expect(calls.viewedCalls).toBe(1);
        expect(calls.confirmCalls).toBe(1);
      });
      expect(window.location.pathname).toBe(path);
      expect(window.location.search).toBe("");
      expect(window.location.hash).toBe("");
      expect(window.sessionStorage.getItem(publicOfferTokenStorageKey)).toBe(capabilityToken);
      expect(screen.queryByRole("heading", { name: "Вход" })).not.toBeInTheDocument();
    },
  );
});
