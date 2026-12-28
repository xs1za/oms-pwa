const httpMethods = new Set(["get", "put", "post", "delete", "options", "head", "patch", "trace"]);

const allowedOperations = new Map([
  ["/v1/me/performer-profile", new Set(["GET"])],
  ["/v1/me/documents", new Set(["POST"])],
  ["/v1/me/identifiers/{identifierType}", new Set(["PUT"])],
  ["/v1/me/performer-profile/engagement-type", new Set(["PUT"])],
  ["/v1/shifts/available", new Set(["GET"])],
  ["/v1/shifts/{shiftId}", new Set(["GET"])],
  ["/v1/shifts/{shiftId}/bookings", new Set(["POST"])],
  ["/v1/bookings", new Set(["GET"])],
  ["/v1/bookings/{bookingId}", new Set(["GET"])],
  ["/v1/bookings/{bookingId}/cancel", new Set(["POST"])],
  ["/v1/notification-channels", new Set(["GET"])],
  ["/v1/notification-channels/preferred", new Set(["PUT"])],
  ["/v1/notification-channels/telegram", new Set(["DELETE"])],
  ["/v1/notification-channels/telegram/link", new Set(["POST"])],
  ["/v1/notification-channels/telegram/link/{link_id}/confirm", new Set(["POST"])],
  ["/v1/shift-offers/{token}", new Set(["GET"])],
  ["/v1/shift-offers/{token}/viewed", new Set(["POST"])],
  ["/v1/shift-offers/{token}/accept", new Set(["POST"])],
  ["/v1/shift-offers/{token}/decline", new Set(["POST"])],
  ["/v1/offer-links/{token}/confirm", new Set(["POST"])],
]);

export function isPerformerOperation(path, method) {
  const normalizedMethod = String(method).toUpperCase();
  if (path.startsWith("/v1/auth/")) return httpMethods.has(normalizedMethod.toLowerCase());
  return allowedOperations.get(path)?.has(normalizedMethod) ?? false;
}

export function isPerformerPath(path) {
  return path.startsWith("/v1/auth/") || allowedOperations.has(path);
}

function collectReferences(value, queue) {
  if (Array.isArray(value)) {
    for (const item of value) collectReferences(item, queue);
    return;
  }
  if (typeof value !== "object" || value === null) return;

  for (const [key, nested] of Object.entries(value)) {
    if (key === "$ref" && typeof nested === "string" && nested.startsWith("#/components/")) {
      const [, , category, ...nameParts] = nested.split("/");
      if (category && nameParts.length > 0) {
        queue.push([category.replaceAll("~1", "/").replaceAll("~0", "~"), nameParts.join("/").replaceAll("~1", "/").replaceAll("~0", "~")]);
      }
    } else {
      collectReferences(nested, queue);
    }
  }
}

function filterPathItem(path, item) {
  if (typeof item !== "object" || item === null || Array.isArray(item)) return null;
  const filteredItem = {};
  let hasAllowedOperation = false;

  for (const [key, value] of Object.entries(item)) {
    if (httpMethods.has(key.toLowerCase())) {
      if (!isPerformerOperation(path, key)) continue;
      filteredItem[key] = value;
      hasAllowedOperation = true;
    } else {
      filteredItem[key] = value;
    }
  }

  return hasAllowedOperation ? filteredItem : null;
}

export function assertPerformerDocument(document) {
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    if (typeof item !== "object" || item === null) continue;
    for (const method of Object.keys(item)) {
      if (!httpMethods.has(method.toLowerCase())) continue;
      if (!isPerformerOperation(path, method)) {
        throw new Error(`OpenAPI document contains a non-performer operation: ${method.toUpperCase()} ${path}`);
      }
    }
  }
}

export function filterPerformerOpenApi(document) {
  const paths = {};
  for (const [path, item] of Object.entries(document.paths ?? {})) {
    const filteredItem = filterPathItem(path, item);
    if (filteredItem) paths[path] = filteredItem;
  }
  const filtered = {
    openapi: document.openapi,
    info: document.info,
    ...(document.servers ? { servers: document.servers } : {}),
    ...(document.security ? { security: document.security } : {}),
    paths,
    components: {},
  };

  const queue = [];
  collectReferences(paths, queue);
  collectReferences(filtered.security, queue);

  while (queue.length > 0) {
    const [category, name] = queue.shift();
    const sourceGroup = document.components?.[category];
    if (!sourceGroup || !Object.hasOwn(sourceGroup, name)) continue;

    const targetGroup = (filtered.components[category] ??= {});
    if (Object.hasOwn(targetGroup, name)) continue;
    targetGroup[name] = sourceGroup[name];
    collectReferences(sourceGroup[name], queue);
  }

  assertPerformerDocument(filtered);
  return filtered;
}
