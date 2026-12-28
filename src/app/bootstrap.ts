import { restoreSession } from "../auth/session";

export async function prepareSession(restore: () => Promise<boolean> = restoreSession): Promise<void> {
  try {
    await restore();
  } catch {
    // refresh failure clears the session and starts the redirect to /login
  }
}
