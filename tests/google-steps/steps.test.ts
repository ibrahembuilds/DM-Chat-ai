import { describe, expect, it } from "vitest";
import { describeStep, newStep, outputsOf, STEP_META, STEP_ORDER } from "@/lib/flows";
import { fillTemplate } from "@/lib/template";
import { emptyContact } from "@/lib/contacts";

describe("Google steps on the canvas", () => {
  it("are listed with sensible defaults", () => {
    for (const t of ["gmail", "book", "sheet", "event"] as const) {
      expect(STEP_ORDER).toContain(t);
      expect(STEP_META[t].group).toBe("Google");
    }
    expect(newStep("gmail")).toMatchObject({ type: "gmail", to: "contact", subject: expect.any(String), body: expect.stringContaining("{name}") });
    expect(newStep("book")).toMatchObject({ type: "book", question: expect.any(String) });
    expect(newStep("sheet")).toMatchObject({ type: "sheet", sheetId: "", sheetUrl: "" });
    expect(newStep("event")).toMatchObject({ type: "event", amount: 1, unit: "days", lengthMin: 15, title: expect.stringContaining("{name}") });
  });

  it("booking has Booked and Anything else paths; the rest have one", () => {
    expect(outputsOf(newStep("book")).map((o) => o.id)).toEqual(["booked", "other"]);
    for (const t of ["gmail", "sheet", "event"] as const) expect(outputsOf(newStep(t)).map((o) => o.id)).toEqual(["out"]);
  });

  it("describes each step in one line", () => {
    const name = () => "";
    expect(describeStep({ ...newStep("gmail"), subject: "Welcome!" } as never, name)).toBe("Email the contact: “Welcome!”");
    expect(describeStep({ ...newStep("sheet"), title: "Leads", sheetId: "s1" } as never, name)).toBe("Add a row to “Leads”");
    expect(describeStep(newStep("sheet"), name)).toBe("No sheet yet. Create one in the panel.");
    expect(describeStep({ ...newStep("event"), title: "Call {name}", amount: 2, unit: "hours" } as never, name)).toBe("“Call {name}” in 2 hours");
  });
});

describe("placeholders", () => {
  const contact = emptyContact({ name: "Jess", email: "jess@example.com", fields: { goal: "Get stronger", "Budget range": "$500" } });

  it("fills contact details and saved answers", () => {
    expect(fillTemplate("Hi {name}, about {goal} ({ budget range }) at {email}", contact, "instagram")).toBe("Hi Jess, about Get stronger ($500) at jess@example.com");
    expect(fillTemplate("From {channel}", contact, "instagram")).toBe("From Instagram");
  });

  it("leaves nothing odd behind when a value is missing", () => {
    expect(fillTemplate("Phone: {phone}. {unknown}", contact, "website")).toBe("Phone: . ");
    expect(fillTemplate("Hi {name}", emptyContact({ name: "" }), "website")).toBe("Hi there");
  });
});
