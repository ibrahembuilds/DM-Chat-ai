import { beforeEach, describe, expect, it } from "vitest";
import { POST } from "@/app/api/widget/route";
import { useTempDataDir } from "./knowledge/helpers";

beforeEach(() => {
  useTempDataDir();
});

const send = (v: string, ip: string) =>
  POST(new Request("http://x/api/widget", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ v, text: "hi" }) }));

describe("website chat rate limit", () => {
  it("slows down a visitor who floods it, without blocking others", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await send("floodvisitor01", "9.9.9.1")).status);
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);
    expect((await send("othervisitor01", "9.9.9.2")).status).toBe(200);
  });

  it("answers bad requests with CORS headers so the widget can read them", async () => {
    const r = await POST(new Request("http://x/api/widget", { method: "POST", body: "not json" }));
    expect(r.status).toBe(400);
    expect(r.headers.get("Access-Control-Allow-Origin")).toBe("*");
  });
});
