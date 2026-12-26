import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/channels/route";
import { GET as VERIFY, POST as HOOK } from "@/app/api/webhooks/meta/route";
import { connectAccount, refreshInstagram } from "@/lib/channels/connect";
import { isPublicPath } from "@/lib/auth";
import { readDb } from "@/lib/store";
import { useTempDataDir } from "../knowledge/helpers";
import { ACCOUNT, connect, fakeMeta, igMessage, SECRET, sign } from "./helpers";

vi.mock("next/server", async (original) => ({ ...(await original<object>()), connection: async () => {}, after: () => {} }));

const post = (json: object) => POST(new Request("https://chat.example.com/api/channels", { method: "POST", body: JSON.stringify(json) }));

beforeEach(() => void useTempDataDir());
afterEach(() => vi.unstubAllGlobals());

describe("connecting an account", () => {
  it("checks the token with Meta, asks for its messages, and never sends secrets back", async () => {
    const meta = fakeMeta((c) => (c.url.includes("/me") ? { json: { user_id: ACCOUNT.instagram, username: "bright.coaching" } } : undefined));
    const res = await post({ channel: "instagram", accessToken: " IGtoken-abcd ", appSecret: SECRET });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(JSON.parse(body).instagram).toMatchObject({ name: "@bright.coaching", subscribed: true, tokenHint: "••••abcd" });
    expect(body).not.toContain("IGtoken");
    expect(body).not.toContain(SECRET);
    expect(meta.calls.some((c) => c.method === "POST" && c.url.includes(`${ACCOUNT.instagram}/subscribed_apps`) && c.url.includes("comments"))).toBe(true);
    const got = await (await GET(new Request("https://chat.example.com/api/channels"))).text();
    expect(got).not.toContain("IGtoken");
    expect(got).not.toContain(SECRET);
  });

  it("saves nothing when Meta refuses the token", async () => {
    fakeMeta(() => ({ status: 400, json: { error: { code: 190, message: "Invalid OAuth access token" } } }));
    const res = await post({ channel: "messenger", accessToken: "bad", appSecret: SECRET });
    expect(res.status).toBe(400);
    expect(readDb().channels.messenger).toBeNull();
  });

  it("catches common copy mistakes before calling Meta", async () => {
    const meta = fakeMeta();
    await expect(connectAccount("instagram", { accessToken: "t", appSecret: "short" })).rejects.toThrow("32 letters and numbers");
    await expect(connectAccount("whatsapp", { accessToken: "t", appSecret: SECRET, phoneNumberId: "+1 650 555", businessId: "102290129340398" })).rejects.toThrow("Phone number ID");
    expect(meta.calls).toEqual([]);
  });

  it("keeps the connection when only the subscription failed, and says why", async () => {
    fakeMeta((c) => (c.url.includes("subscribed_apps") ? { status: 403, json: { error: { code: 200, message: "Requires pages_manage_metadata" } } } : { json: { id: ACCOUNT.messenger, name: "Bright" } }));
    const c = await connectAccount("messenger", { accessToken: "t", appSecret: SECRET });
    expect(c).toMatchObject({ name: "Bright", subscribed: false, subscribeError: "Requires pages_manage_metadata" });
  });

  it("disconnects", async () => {
    connect("messenger");
    fakeMeta();
    await DELETE(new Request("https://chat.example.com/api/channels?channel=messenger", { method: "DELETE" }));
    expect(readDb().channels.messenger).toBeNull();
  });

  it("renews the Instagram token before it runs out", async () => {
    connect("instagram", { refreshAt: new Date(Date.now() - 1000).toISOString() });
    fakeMeta(() => ({ json: { access_token: "new-token", expires_in: 60 * 86400 } }));
    const db = readDb();
    expect(await refreshInstagram(db)).toBe(1);
    expect(db.channels.instagram?.accessToken).toBe("new-token");
    expect(Date.parse(db.channels.instagram!.refreshAt!)).toBeGreaterThan(Date.now() + 20 * 86400_000);
  });
});

describe("the webhook address", () => {
  const url = (q: string) => new Request(`https://chat.example.com/api/webhooks/meta?${q}`);
  it("is public, because Meta can't log in", () => {
    expect(isPublicPath("/api/webhooks/meta")).toBe(true);
    expect(isPublicPath("/api/channels")).toBe(false);
  });
  it("answers Meta's check only with the right verify token", async () => {
    const token = readDb().channels.verifyToken;
    const ok = await VERIFY(url(`hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=12345`));
    expect(await ok.text()).toBe("12345");
    expect(readDb().channels.verifiedAt).toBeTruthy();
    expect((await VERIFY(url("hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1"))).status).toBe(403);
    expect((await VERIFY(url("hub.mode=subscribe&hub.challenge=1"))).status).toBe(403);
  });
  it("saves signed messages and refuses everything else", async () => {
    connect("instagram");
    const body = JSON.stringify(igMessage("hello"));
    const send = (signature?: string) => HOOK(new Request("https://chat.example.com/api/webhooks/meta", { method: "POST", body, headers: signature ? { "x-hub-signature-256": signature } : {} }));
    expect((await send()).status).toBe(403);
    expect((await send(sign(body, "wrong"))).status).toBe(403);
    expect(readDb().inbound).toEqual([]);
    expect((await send(sign(body))).status).toBe(200);
    expect(readDb().inbound).toHaveLength(1);
  });
  it("also accepts the Instagram app secret", async () => {
    const other = "f".repeat(32);
    connect("instagram", { instagramSecret: other });
    const body = JSON.stringify(igMessage("hello"));
    expect((await HOOK(new Request("https://x.example/api/webhooks/meta", { method: "POST", body, headers: { "x-hub-signature-256": sign(body, other) } }))).status).toBe(200);
  });
});
