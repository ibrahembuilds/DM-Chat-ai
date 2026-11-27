import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkSession, isPublicPath, makeSession, passwordEnabled, removePassword, setPassword, verifyPassword, __resetAuth } from "@/lib/auth";
import { proxy } from "@/proxy";
import { useTempDataDir } from "./knowledge/helpers";

beforeEach(() => {
  useTempDataDir();
  delete process.env.DMAICHAT_PASSWORD;
  __resetAuth();
});
afterEach(() => {
  delete process.env.DMAICHAT_PASSWORD;
});

const req = (path: string, cookie?: string) => new NextRequest(`http://localhost:3000${path}`, { headers: cookie ? { cookie: `dmai_session=${cookie}` } : {} });

describe("password", () => {
  it("is off until you set one; then only the right password works", () => {
    expect(passwordEnabled()).toBe(false);
    setPassword("correct horse battery");
    expect(passwordEnabled()).toBe(true);
    expect(verifyPassword("correct horse battery")).toBe(true);
    expect(verifyPassword("wrong")).toBe(false);
    removePassword();
    expect(passwordEnabled()).toBe(false);
  });

  it("refuses short passwords", () => {
    expect(() => setPassword("short")).toThrow("at least 8 characters");
  });

  it("can come from DMAICHAT_PASSWORD", () => {
    process.env.DMAICHAT_PASSWORD = "from-the-environment";
    expect(passwordEnabled()).toBe(true);
    expect(verifyPassword("from-the-environment")).toBe(true);
  });
});

describe("sessions", () => {
  it("accepts its own cookie, rejects changed or expired ones", () => {
    setPassword("correct horse battery");
    const now = Date.now();
    const s = makeSession(now);
    expect(checkSession(s, now)).toBe(true);
    expect(checkSession(s.replace(/.$/, (c) => (c === "a" ? "b" : "a")), now)).toBe(false);
    expect(checkSession(s, now + 31 * 24 * 3_600_000)).toBe(false);
    expect(checkSession(undefined, now)).toBe(false);
  });

  it("changing the password logs everyone out", () => {
    setPassword("correct horse battery");
    const s = makeSession();
    setPassword("another good password");
    expect(checkSession(s)).toBe(false);
  });
});

describe("what needs a login", () => {
  it("keeps customer-facing pages public", () => {
    for (const p of ["/w", "/widget.js", "/api/widget", "/book/peak", "/api/book/peak/times", "/u/abc.def", "/api/u/abc.def", "/api/t/o/x", "/api/t/c/x", "/login", "/api/login", "/api/cron", "/_next/static/x.js", "/logo.svg"]) {
      expect(isPublicPath(p)).toBe(true);
    }
    for (const p of ["/", "/settings", "/email", "/api/settings", "/api/conversations", "/api/google/connect", "/api/email/campaigns"]) {
      expect(isPublicPath(p)).toBe(false);
    }
  });

  it("without a password everything is open (like before)", () => {
    expect(proxy(req("/settings")).headers.get("x-middleware-next")).toBe("1");
  });

  it("with a password: pages go to the login screen, the API says 401, a valid cookie gets through", async () => {
    setPassword("correct horse battery");
    const page = proxy(req("/settings"));
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toBe("http://localhost:3000/login?next=%2Fsettings");
    const api = proxy(req("/api/settings"));
    expect(api.status).toBe(401);
    expect(proxy(req("/book/peak")).headers.get("x-middleware-next")).toBe("1");
    expect(proxy(req("/settings", makeSession())).headers.get("x-middleware-next")).toBe("1");
  });
});
