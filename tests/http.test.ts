import { describe, expect, it } from "vitest";
import { invalidJson, readJson } from "@/lib/http";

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
