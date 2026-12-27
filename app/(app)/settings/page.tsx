"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AiSettings } from "@/components/ai/connect-ai";
import { BookingSettingsCard } from "@/components/booking/booking-settings";
import { GoogleSettings } from "@/components/booking/google-settings";
import { EmailSettings } from "@/components/email/email-settings";
import { ConnectAgents } from "@/components/mcp/connect-agents";
import { SecuritySettings } from "@/components/security-settings";
import { Button, Card, Field, Input, PageHeader, Switch, Textarea } from "@/components/ui";
import { api, errorText, useHashScroll } from "@/lib/client";
import type { Settings } from "@/lib/types";

/** In the order most people need them. The ids are used by links like /settings#google. */
const SECTIONS = [
  { id: "ai", label: "Your AI" },
  { id: "business", label: "Business info" },
  { id: "autopilot", label: "Autopilot" },
  { id: "agents-access", label: "Claude & ChatGPT" },
  { id: "google", label: "Google" },
  { id: "email", label: "Email" },
  { id: "booking", label: "Booking" },
  { id: "security", label: "Security" },
];

export default function SettingsPage() {
  useHashScroll();
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <PageHeader title="Settings" description="Your AI, your business details, email and booking." />
      <div className="lg:grid lg:grid-cols-[168px_minmax(0,1fr)] lg:gap-10">
        <nav aria-label="Settings sections" className="mb-6 lg:mb-0">
          <ul className="flex flex-wrap gap-1.5 lg:sticky lg:top-6 lg:block lg:space-y-0.5">
            {SECTIONS.map((x) => (
              <li key={x.id}>
                <a href={`#${x.id}`} className="block rounded-full border border-line px-3 py-1 text-[13px] text-muted hover:bg-hover hover:text-text lg:rounded-lg lg:border-0 lg:px-2.5 lg:py-1.5">
                  {x.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="space-y-6">
          <div id="ai" className="scroll-mt-6">
            <AiSettings />
          </div>
          <Business />
          <ConnectAgents />
          <GoogleSettings />
          <EmailSettings />
          <BookingSettingsCard />
          <SecuritySettings />
          <GuideCard />
        </div>
      </div>
    </div>
  );
}

/** Brings back the Get started guide after it was hidden. */
function GuideCard() {
  const router = useRouter();
  return (
    <Card
      title="Get started guide"
      description="The step-by-step setup list, and the button to remove the sample chats."
      actions={
        <Button
          size="sm"
          variant="secondary"
          onClick={async () => {
            await api("/api/setup", { method: "POST", json: { action: "show" } });
            router.push("/start");
          }}
        >
          Open guide
        </Button>
      }
    />
  );
}

function Business() {
  const [s, setS] = useState<Settings | null>(null);
  const [saved, setSaved] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    api<Settings>("/api/settings").then(setS, (e) => setProblem(errorText(e)));
  }, []);
  if (!s) return <Card id="business">{problem ?? "Loading…"}</Card>;

  const set = (patch: Partial<Settings>) => {
    setS({ ...s, ...patch });
    setSaved(false);
  };
  /** Only sends the given fields, so it never overwrites changes made in the other cards. */
  async function save(json: Partial<Settings>) {
    setProblem(null);
    try {
      await api<Settings>("/api/settings", { method: "PUT", json });
      return true;
    } catch (e) {
      setProblem(`Not saved: ${errorText(e)}`);
      return false;
    }
  }

  return (
    <>
      <Card id="business" title="Business info" description="Every agent can use these facts. Write one fact per line.">
        <div className="space-y-4">
          <Field label="Business name" htmlFor="biz">
            <Input id="biz" value={s.businessName} onChange={(e) => set({ businessName: e.target.value })} />
          </Field>
          <Field label="Facts" htmlFor="info" hint="Prices, products, hours, shipping, refunds, links. Agents are told not to make up anything that isn't here.">
            <Textarea id="info" rows={10} value={s.businessInfo} onChange={(e) => set({ businessInfo: e.target.value })} />
          </Field>
          <div className="flex items-center justify-end gap-3">
            {problem && <p className="text-[13px] text-danger">{problem}</p>}
            <Button onClick={async () => setSaved(await save({ businessName: s.businessName, businessInfo: s.businessInfo }))} disabled={saved}>
              {saved ? "Saved" : "Save"}
            </Button>
          </div>
        </div>
      </Card>
      <Card
        id="autopilot"
        title="Autopilot"
        description={s.autopilot ? "On: agents answer customers by themselves." : "Off: agents don't answer. They only write drafts for you in the Inbox."}
        actions={
          <Switch
            label="Autopilot"
            checked={s.autopilot}
            onChange={async (autopilot) => {
              setS({ ...s, autopilot });
              if (!(await save({ autopilot }))) setS((x) => x && { ...x, autopilot: !autopilot });
            }}
          />
        }
      />
    </>
  );
}
