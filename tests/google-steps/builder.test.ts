import { beforeEach, describe, expect, it } from "vitest";
import { buildAutomations } from "@/lib/ai/builder";
import { chain, newStep } from "@/lib/flows";
import { readDb } from "@/lib/store";
import type { Db } from "@/lib/types";
import { useTempDataDir } from "../knowledge/helpers";

let db: Db;
beforeEach(() => {
  useTempDataDir();
  db = structuredClone(readDb());
});

describe("Build with AI knows the Google steps (demo builder)", () => {
  it("builds a flow with Sheets, Gmail, booking and a reminder", async () => {
    const r = await buildAutomations(db, [
      { role: "user", text: "When someone comments PLAN, ask their email, add them to a Google Sheet, email them the guide, offer a call and remind me tomorrow" },
    ]);
    const types = r.automations[0].steps.map((s) => s.type);
    for (const t of ["ask", "sheet", "gmail", "book", "event"]) expect(types).toContain(t);
    expect(types).not.toContain("webhook");
  });

  it("still uses Send to app for Zapier", async () => {
    const r = await buildAutomations(db, [{ role: "user", text: "When someone DMs LINK, send them to my zapier webhook" }]);
    expect(r.automations[0].steps.map((s) => s.type)).toContain("webhook");
  });
});

describe("chain", () => {
  it("continues after a booking step on its Booked path", () => {
    const book = newStep("book");
    const msg = newStep("message");
    const edges = chain([book, msg]);
    expect(edges.find((e) => e.from === book.id)?.handle).toBe("booked");
  });
});
