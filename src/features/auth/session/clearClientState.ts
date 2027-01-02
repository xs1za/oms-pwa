import type { QueryClient } from "@tanstack/react-query";
import { clearSession, closeSessionDatabase } from "../../../auth/session";
import { clearRegistrationTicket } from "./registrationTicket";
import { clearAllRetryTimers } from "./retryTimers";

const sessionDatabaseName = "oms-performer-pwa";

function deleteIndexedDatabase(name: string): Promise<void> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve();
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.deleteDatabase(name);
    } catch {
      resolve();
      return;
    }
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

async function clearIndexedDb(): Promise<void> {
  await closeSessionDatabase().catch(() => undefined);
  const names = new Set<string>([sessionDatabaseName]);
  if (typeof indexedDB !== "undefined" && typeof indexedDB.databases === "function") {
    try {
      const databases = await indexedDB.databases();
      for (const database of databases) {
        if (database.name) names.add(database.name);
      }
    } catch {
      // Enumeration is not supported in every browser; the session database is still cleared.
    }
  }
  await Promise.all(Array.from(names, (name) => deleteIndexedDatabase(name)));
}

async function clearServiceWorkerCaches(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
  } catch {
    // Logout and password reset must not fail because Cache Storage is unavailable.
  }
}

export async function clearLocalAuthState(queryClient?: Pick<QueryClient, "clear">): Promise<void> {
  try {
    await clearSession();
  } catch {
    // clearSession clears the in-memory access token before touching IndexedDB.
  }
  try {
    clearRegistrationTicket();
    clearAllRetryTimers();
  } catch {
    // Session storage can be restricted in private browsing modes.
  }
  queryClient?.clear();
  await clearIndexedDb();
  await clearServiceWorkerCaches();
}
