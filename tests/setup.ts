import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll, vi } from "vitest";
import { clearSession } from "../src/auth/session";
import { redirectToLogin } from "../src/auth/redirect";
import { server } from "./mocks/server";

vi.mock("../src/auth/redirect", () => ({
  redirectToLogin: vi.fn(),
}));

beforeAll(() => server.listen());
afterEach(async () => {
  server.resetHandlers();
  await clearSession();
  vi.mocked(redirectToLogin).mockReset();
});
afterAll(() => server.close());
