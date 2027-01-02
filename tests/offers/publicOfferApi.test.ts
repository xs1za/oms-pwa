import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it } from "vitest";
import { ApiClient } from "../../src/api/http";
import { setSession } from "../../src/auth/session";
import {
  acceptPublicOffer,
  confirmOfferLink,
  declinePublicOffer,
  getPublicOffer,
  markPublicOfferViewed,
} from "../../src/features/offers/publicOfferApi";
import { server } from "../mocks/server";

const baseUrl = "https://api.test";
const capabilityToken = "capability-token_123";
const trackingToken = "tracking-token_456";

function recordRequest(request: Request, method: string, path: string) {
  return {
    method,
    path,
    authorization: request.headers.get("authorization"),
  };
}

describe("public offer API", () => {
  afterEach(() => {
    window.sessionStorage.clear();
  });

  it("uses anonymous requests without Authorization for every public endpoint", async () => {
    await setSession({
      access_token: "access-marker",
      refresh_token: "refresh-marker",
      token_type: "bearer",
      expires_at: "2026-12-24T11:00:00Z",
    });

    const requests: Array<{ method: string; path: string; authorization: string | null }> = [];
    const offer = {
      offer: { id: "offer-1", status: "sent", expires_at: "2026-12-24T18:00:00Z" },
      shift: {
        starts_at: "2026-12-25T09:00:00Z",
        ends_at: "2026-12-25T17:00:00Z",
        timezone: "Europe/Moscow",
        client: { name: "Клиент", object_name: "Объект" },
        location: { address: "ул. Пример, 1", city: "Москва", country_code: "RU" },
        pay: { rate: "400.00", currency: "RUB", unit: "hour", total: "3200.00" },
        on_site_contact: "secret-contact",
      },
      available: true,
      reason: null,
    };
    const availability = {
      status: "logged",
      offerStatus: "viewed",
      shiftStatus: "A20_SOURCING",
      available: true,
      reason: null,
    };

    server.use(
      http.get(`${baseUrl}/v1/shift-offers/:token`, ({ request, params }) => {
        requests.push(recordRequest(request, "GET", `/v1/shift-offers/${String(params.token)}`));
        return HttpResponse.json(offer);
      }),
      http.post(`${baseUrl}/v1/shift-offers/:token/viewed`, ({ request, params }) => {
        requests.push(recordRequest(request, "POST", `/v1/shift-offers/${String(params.token)}/viewed`));
        return HttpResponse.json(availability);
      }),
      http.post(`${baseUrl}/v1/offer-links/:token/confirm`, ({ request, params }) => {
        requests.push(recordRequest(request, "POST", `/v1/offer-links/${String(params.token)}/confirm`));
        return HttpResponse.json({ confirmed: true });
      }),
      http.post(`${baseUrl}/v1/shift-offers/:token/accept`, ({ request, params }) => {
        requests.push(recordRequest(request, "POST", `/v1/shift-offers/${String(params.token)}/accept`));
        return HttpResponse.json({
          offer: { id: "offer-1", status: "won" },
          assignment: { id: "assignment-1", status: "assigned" },
          shift: { id: "shift-1", status: "A30_CHOICE" },
        });
      }),
      http.post(`${baseUrl}/v1/shift-offers/:token/decline`, ({ request, params }) => {
        requests.push(recordRequest(request, "POST", `/v1/shift-offers/${String(params.token)}/decline`));
        return HttpResponse.json(offer);
      }),
    );

    const client = new ApiClient(baseUrl);
    await expect(getPublicOffer(capabilityToken, client)).resolves.toMatchObject({ available: true });
    await expect(markPublicOfferViewed(capabilityToken, client)).resolves.toMatchObject({ status: "logged" });
    await expect(confirmOfferLink(trackingToken, client)).resolves.toEqual({ confirmed: true });
    await expect(acceptPublicOffer(capabilityToken, client)).resolves.toMatchObject({
      offer: { status: "won" },
    });
    await expect(declinePublicOffer(capabilityToken, client)).resolves.toMatchObject({
      offer: { status: "sent" },
    });

    expect(requests).toEqual([
      { method: "GET", path: `/v1/shift-offers/${capabilityToken}`, authorization: null },
      { method: "POST", path: `/v1/shift-offers/${capabilityToken}/viewed`, authorization: null },
      { method: "POST", path: `/v1/offer-links/${trackingToken}/confirm`, authorization: null },
      { method: "POST", path: `/v1/shift-offers/${capabilityToken}/accept`, authorization: null },
      { method: "POST", path: `/v1/shift-offers/${capabilityToken}/decline`, authorization: null },
    ]);
  });

  it("encodes capability and tracking tokens in paths and never retries failed POST requests", async () => {
    let viewedCalls = 0;
    let acceptCalls = 0;
    const seenPaths: string[] = [];

    server.use(
      http.post(`${baseUrl}/v1/shift-offers/:token/viewed`, ({ request }) => {
        viewedCalls += 1;
        seenPaths.push(new URL(request.url).pathname);
        return HttpResponse.json({ detail: { code: "people_service_unavailable", message: "down" } }, { status: 503 });
      }),
      http.post(`${baseUrl}/v1/shift-offers/:token/accept`, ({ request }) => {
        acceptCalls += 1;
        seenPaths.push(new URL(request.url).pathname);
        return HttpResponse.error();
      }),
    );

    const client = new ApiClient(baseUrl);
    await expect(markPublicOfferViewed("token/with space", client)).rejects.toMatchObject({ httpStatus: 503 });
    expect(viewedCalls).toBe(1);
    expect(seenPaths[0]).toBe("/v1/shift-offers/token%2Fwith%20space/viewed");

    await expect(acceptPublicOffer("token/with space", client)).rejects.toMatchObject({
      code: "unknown_error",
      httpStatus: 0,
    });
    expect(acceptCalls).toBe(1);
    expect(seenPaths[1]).toBe("/v1/shift-offers/token%2Fwith%20space/accept");
  });

  it("normalizes the legacy raw shift response and strips on_site_contact from PWA state", async () => {
    server.use(
      http.get(`${baseUrl}/v1/shift-offers/:token`, () =>
        HttpResponse.json({
          offer: { id: "offer-1", status: "sent", expires_at: "2026-12-24T18:00:00Z" },
          shift: {
            id: "shift-1",
            status: "A20_SOURCING",
            starts_at: "2026-12-25T09:00:00Z",
            ends_at: "2026-12-25T17:00:00Z",
            location: "ул. Складская, 1",
            pay_rate: "400.00",
            pay_currency: "RUB",
            pay_unit: "hour",
            on_site_contact: "secret-contact",
            internal_field: "must-not-survive",
          },
          performer: { id: "performer-1", email: "secret@example.test" },
          available: true,
          reason: null,
        }),
      ),
      http.post(`${baseUrl}/v1/shift-offers/:token/accept`, () =>
        HttpResponse.json({
          offer: { id: "offer-1", status: "won" },
          assignment: {
            id: "assignment-1",
            shift_id: "shift-1",
            performer_id: "performer-1",
            status: "assigned",
            engagement_type: "self_employed",
            assigned_at: "2026-12-24T12:00:00Z",
          },
          shift: {
            id: "shift-1",
            status: "A30_CHOICE",
            on_site_contact: "secret-contact",
            internal_field: "must-not-survive",
          },
        }),
      ),
    );

    const client = new ApiClient(baseUrl);
    const offer = await getPublicOffer(capabilityToken, client);
    expect(offer).toEqual({
      offer: { id: "offer-1", status: "sent", expires_at: "2026-12-24T18:00:00Z" },
      shift: {
        starts_at: "2026-12-25T09:00:00Z",
        ends_at: "2026-12-25T17:00:00Z",
        timezone: null,
        client: { name: null, object_name: null },
        location: { address: "ул. Складская, 1", city: null, country_code: null },
        pay: { rate: "400.00", currency: "RUB", unit: "hour", total: null },
        on_site_contact: null,
      },
      available: true,
      reason: null,
    });
    expect(JSON.stringify(offer)).not.toContain("secret-contact");
    expect(JSON.stringify(offer)).not.toContain("must-not-survive");
    expect(JSON.stringify(offer)).not.toContain("secret@example.test");

    const accepted = await acceptPublicOffer(capabilityToken, client);
    expect(accepted).toEqual({
      offer: { id: "offer-1", status: "won" },
      assignment: {
        id: "assignment-1",
        status: "assigned",
        engagement_type: "self_employed",
        assigned_at: "2026-12-24T12:00:00Z",
      },
      shift: { id: "shift-1", status: "A30_CHOICE" },
    });
    expect(JSON.stringify(accepted)).not.toContain("secret-contact");
    expect(JSON.stringify(accepted)).not.toContain("must-not-survive");
  });
});
