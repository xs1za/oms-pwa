import "fake-indexeddb/auto";
import { afterAll, afterEach, beforeAll } from "vitest";
import { clearSession } from "../src/auth/session";
import { server } from "./mocks/server";

beforeAll(() => server.listen());
afterEach(async () => {
  server.resetHandlers();
  await clearSession();
});
afterAll(() => server.close());
