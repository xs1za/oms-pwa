const exactPaths = new Set([
  "/v1/me/performer-profile",
  "/v1/me/documents",
  "/v1/me/identifiers/{identifierType}",
  "/v1/me/performer-profile/engagement-type",
  "/v1/shifts/available",
  "/v1/shifts/{shiftId}",
  "/v1/bookings",
  "/v1/bookings/{bookingId}",
  "/v1/bookings/{bookingId}/cancel",
  "/v1/offer-links/{token}/confirm",
]);

export function isPerformerPath(path) {
  return (
    path.startsWith("/v1/auth/") ||
    exactPaths.has(path) ||
    path === "/v1/notification-channels" ||
    path.startsWith("/v1/notification-channels/") ||
    path === "/v1/shift-offers/{token}" ||
    path.startsWith("/v1/shift-offers/{token}/")
  );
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

export function filterPerformerOpenApi(document) {
  const paths = Object.fromEntries(Object.entries(document.paths ?? {}).filter(([path]) => isPerformerPath(path)));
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

  return filtered;
}
