import type { components } from "../../api/generated/openapi";
import { apiClient, type ApiClient } from "../../api/http";

type GeneratedPublicOffer = components["schemas"]["PublicOffer"];
type GeneratedCatalogShift = components["schemas"]["CatalogShift"];
type GeneratedCatalogClient = components["schemas"]["CatalogClient"];
type GeneratedCatalogLocation = components["schemas"]["CatalogLocation"];
type GeneratedCatalogPay = GeneratedCatalogShift["pay"];
type GeneratedShiftOffer = components["schemas"]["ShiftOffer"];
type GeneratedShiftAssignment = components["schemas"]["ShiftAssignment"];
type GeneratedAcceptResult = components["schemas"]["OfferAcceptResult"];

export type PublicOfferShift = Pick<GeneratedCatalogShift, "starts_at" | "ends_at"> & {
  timezone: GeneratedCatalogShift["timezone"] | null;
  client: Pick<GeneratedCatalogClient, "name" | "object_name">;
  location: Pick<GeneratedCatalogLocation, "address" | "city" | "country_code">;
  pay: {
    rate: GeneratedCatalogPay["rate"];
    currency: GeneratedCatalogPay["currency"] | null;
    unit: GeneratedCatalogPay["unit"] | null;
    total: GeneratedCatalogPay["total"];
  };
  on_site_contact: string | null;
};

export type PublicOffer = Pick<GeneratedPublicOffer, "available"> & {
  offer: Pick<GeneratedShiftOffer, "id" | "status" | "expires_at">;
  shift: PublicOfferShift;
  reason: GeneratedPublicOffer["reason"];
};

export type OfferAvailability = components["schemas"]["OfferAvailability"];

export type OfferAcceptResult = {
  offer: Pick<GeneratedAcceptResult["offer"], "id" | "status">;
  assignment: {
    id: GeneratedShiftAssignment["id"];
    status: GeneratedShiftAssignment["status"];
    engagement_type: GeneratedShiftAssignment["engagement_type"] | null;
    assigned_at: GeneratedShiftAssignment["assigned_at"] | null;
  };
  shift: Pick<GeneratedAcceptResult["shift"], "id" | "status">;
};

export type OfferLinkConfirmResponse = components["schemas"]["OfferLinkConfirmResponse"];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requireRecord(value: unknown, label: string): Record<string, unknown> {
  if (!isRecord(value)) throw new Error(`Invalid ${label}`);
  return value;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function scalarStringOrNull(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function requiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) throw new Error(`Invalid ${label}`);
  return value;
}

function offerStatus(value: unknown): GeneratedShiftOffer["status"] {
  const status = requiredString(value, "offer status");
  if (!["draft", "sent", "viewed", "accepted", "declined", "won", "lost", "expired", "cancelled"].includes(status)) {
    throw new Error("Invalid offer status");
  }
  return status as GeneratedShiftOffer["status"];
}

function shiftStatus(value: unknown): GeneratedCatalogShift["status"] {
  if (typeof value !== "string") throw new Error("Invalid shift status");
  return value as GeneratedCatalogShift["status"];
}

function engagementType(value: unknown): GeneratedShiftAssignment["engagement_type"] | null {
  return value === "gph" || value === "self_employed" ? value : null;
}

function normalizeShiftPay(shift: Record<string, unknown>): PublicOfferShift["pay"] {
  const pay = isRecord(shift.pay) ? shift.pay : null;
  if (pay) {
    return {
      rate: scalarStringOrNull(pay.rate),
      currency: stringOrNull(pay.currency),
      unit: pay.unit === "shift" || pay.unit === "hour" ? pay.unit : null,
      total: scalarStringOrNull(pay.total),
    };
  }
  return {
    rate: scalarStringOrNull(shift.pay_rate),
    currency: stringOrNull(shift.pay_currency),
    unit: shift.pay_unit === "shift" || shift.pay_unit === "hour" ? shift.pay_unit : null,
    total: null,
  };
}

export function normalizePublicOfferShift(value: unknown): PublicOfferShift {
  const shift = requireRecord(value, "offer shift");
  const client = isRecord(shift.client) ? shift.client : null;
  const location = isRecord(shift.location) ? shift.location : null;
  const legacyLocation = typeof shift.location === "string" ? shift.location : null;
  return {
    starts_at: requiredString(shift.starts_at, "shift starts_at"),
    ends_at: requiredString(shift.ends_at, "shift ends_at"),
    timezone: stringOrNull(shift.timezone),
    client: {
      name: stringOrNull(client?.name),
      object_name: stringOrNull(client?.object_name),
    },
    location: {
      address: location ? stringOrNull(location.address) : legacyLocation,
      city: stringOrNull(location?.city),
      country_code: stringOrNull(location?.country_code),
    },
    pay: normalizeShiftPay(shift),
    // The public projection must never carry the on-site contact into PWA state.
    on_site_contact: null,
  };
}

export function normalizePublicOffer(payload: unknown): PublicOffer {
  const root = requireRecord(payload, "public offer");
  const offer = requireRecord(root.offer, "offer");
  return {
    offer: {
      id: requiredString(offer.id, "offer id"),
      status: offerStatus(offer.status),
      expires_at: requiredString(offer.expires_at, "offer expires_at"),
    },
    shift: normalizePublicOfferShift(root.shift),
    available: root.available === true,
    reason: stringOrNull(root.reason),
  };
}

export function normalizeOfferAvailability(payload: unknown): OfferAvailability {
  const root = requireRecord(payload, "offer availability");
  return {
    status: typeof root.status === "string" ? root.status : "",
    offerStatus: typeof root.offerStatus === "string" ? root.offerStatus : "",
    shiftStatus: shiftStatus(root.shiftStatus),
    available: root.available === true,
    reason: stringOrNull(root.reason),
  };
}

export function normalizeOfferAcceptResult(payload: unknown): OfferAcceptResult {
  const root = requireRecord(payload, "offer accept result");
  const offer = requireRecord(root.offer, "offer");
  const assignment = requireRecord(root.assignment, "assignment");
  const shift = requireRecord(root.shift, "shift");
  return {
    offer: {
      id: requiredString(offer.id, "offer id"),
      status: offerStatus(offer.status),
    },
    assignment: {
      id: requiredString(assignment.id, "assignment id"),
      status: typeof assignment.status === "string" ? assignment.status : "",
      engagement_type: engagementType(assignment.engagement_type),
      assigned_at: stringOrNull(assignment.assigned_at),
    },
    shift: {
      id: requiredString(shift.id, "shift id"),
      status: shiftStatus(shift.status),
    },
  };
}

function offerPath(token: string, suffix = ""): string {
  return `/v1/shift-offers/${encodeURIComponent(token)}${suffix}`;
}

export async function getPublicOffer(
  token: string,
  client: ApiClient = apiClient,
  signal?: AbortSignal,
): Promise<PublicOffer> {
  const payload = await client.request<unknown>(offerPath(token), { auth: "anonymous", signal });
  return normalizePublicOffer(payload);
}

export async function markPublicOfferViewed(
  token: string,
  client: ApiClient = apiClient,
): Promise<OfferAvailability> {
  const payload = await client.request<unknown>(offerPath(token, "/viewed"), {
    method: "POST",
    auth: "anonymous",
  });
  return normalizeOfferAvailability(payload);
}

export function confirmOfferLink(
  trackingToken: string,
  client: ApiClient = apiClient,
): Promise<OfferLinkConfirmResponse> {
  return client.request<OfferLinkConfirmResponse>(
    `/v1/offer-links/${encodeURIComponent(trackingToken)}/confirm`,
    { method: "POST", auth: "anonymous" },
  );
}

export async function acceptPublicOffer(
  token: string,
  client: ApiClient = apiClient,
): Promise<OfferAcceptResult> {
  const payload = await client.request<unknown>(offerPath(token, "/accept"), {
    method: "POST",
    auth: "anonymous",
  });
  return normalizeOfferAcceptResult(payload);
}

export async function declinePublicOffer(
  token: string,
  client: ApiClient = apiClient,
): Promise<PublicOffer> {
  const payload = await client.request<unknown>(offerPath(token, "/decline"), {
    method: "POST",
    auth: "anonymous",
  });
  return normalizePublicOffer(payload);
}
