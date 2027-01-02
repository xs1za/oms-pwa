import type { QueryClient } from "@tanstack/react-query";
import { logoutSession } from "../../../api/auth";
import type { ApiClient } from "../../../api/http";
import { clearLocalAuthState } from "../session/clearClientState";

export type LogoutResult = {
  remoteSucceeded: boolean;
};

export async function logoutEverywhere(
  options: { queryClient?: Pick<QueryClient, "clear">; client?: ApiClient } = {},
): Promise<LogoutResult> {
  let remoteSucceeded = true;
  try {
    await logoutSession(options.client);
  } catch {
    remoteSucceeded = false;
  }

  await clearLocalAuthState(options.queryClient);
  return { remoteSucceeded };
}
