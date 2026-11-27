import { beforeEach, vi } from "vitest";

// No test may reach the real internet (Google, websites…). Tests that need fetch stub it themselves.
beforeEach(() => {
  vi.stubGlobal("fetch", async (url: unknown) => {
    throw new Error(`Test tried to reach the network: ${String(url)}. Stub fetch in this test.`);
  });
});
