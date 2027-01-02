import {
  getAccessToken,
  getAccessTokenExpiresAt,
  refreshAccessToken,
  sessionChangedEvent,
} from "../../../auth/session";

const refreshLeadMs = 30_000;
const minimumDelayMs = 1_000;
const maximumTimeoutMs = 2_000_000_000;

let refreshTimer: number | null = null;
let schedulerStarted = false;

function clearRefreshTimer(): void {
  if (refreshTimer !== null) {
    window.clearTimeout(refreshTimer);
    refreshTimer = null;
  }
}

export function scheduleSessionRefresh(): void {
  clearRefreshTimer();
  if (typeof window === "undefined") return;
  const token = getAccessToken();
  const expiresAt = getAccessTokenExpiresAt();
  if (!token || !expiresAt) return;
  const expiresAtMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresAtMs)) return;
  const delay = Math.max(minimumDelayMs, expiresAtMs - Date.now() - refreshLeadMs);
  refreshTimer = window.setTimeout(() => {
    refreshTimer = null;
    const currentToken = getAccessToken();
    if (!currentToken) return;
    void refreshAccessToken(currentToken).catch(() => {
      // refreshAccessToken already clears the session and redirects on failure.
    });
  }, Math.min(delay, maximumTimeoutMs));
}

export function startSessionRefreshScheduler(): () => void {
  if (typeof window === "undefined") return () => undefined;
  if (schedulerStarted) return () => undefined;
  schedulerStarted = true;
  const onSessionChanged = () => scheduleSessionRefresh();
  window.addEventListener(sessionChangedEvent, onSessionChanged);
  scheduleSessionRefresh();
  return () => {
    window.removeEventListener(sessionChangedEvent, onSessionChanged);
    clearRefreshTimer();
    schedulerStarted = false;
  };
}

export function stopSessionRefreshSchedulerForTests(): void {
  clearRefreshTimer();
}
