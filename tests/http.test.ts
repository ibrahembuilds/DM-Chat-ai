import { describe, expect, it } from "vitest";
import { isLocalAddress, invalidJson, readJson } from "@/lib/http";

const req = (body: string) => new Request("http://x/api", { method: "POST", body, headers: { "content-type": "application/json" } });

describe("readJson", () => {
  it("returns the object, or null for anything that isn't a JSON object", async () => {
    expect(await readJson(req('{"a":1}'))).toEqual({ a: 1 });
    expect(await readJson(req("not json{"))).toBeNull();
    expect(await readJson(req(""))).toBeNull();
    expect(await readJson(req('"text"'))).toBeNull();
    expect(await readJson(req("null"))).toBeNull();
    expect(await readJson(req("[1,2]"))).toBeNull();
  });

  it("bad requests get a plain 400", async () => {
    const r = invalidJson();
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/wasn't valid/);
  });
});

describe("isLocalAddress", () => {
  it("knows which addresses customers can't open", () => {
    for (const a of ["http://localhost:3000", "http://127.0.0.1:3000", "http://192.168.1.20", "http://172.20.0.3", "http://10.0.0.5", "http://[::1]:3000", "http://mac.local:3000", ""]) expect(isLocalAddress(a), a).toBe(true);
    for (const a of ["https://chat.example.com", "http://203.0.113.9:3000", "https://172.example.com", "https://fc-coaching.com"]) expect(isLocalAddress(a), a).toBe(false);
  });
});
