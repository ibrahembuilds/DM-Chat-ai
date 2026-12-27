"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Campaigns } from "@/components/email/campaigns";
import { Sequences } from "@/components/email/sequences";
import { Templates } from "@/components/email/template-editor";
import { PageHeader, Tabs } from "@/components/ui";
import { api } from "@/lib/client";
import type { PublicEmail } from "@/lib/email/public";
import type { Settings } from "@/lib/types";

type Tab = "templates" | "campaigns" | "sequences";

/** Email: reusable templates, campaigns (one email to many) and sequences (a series over days). */
export default function EmailPage() {
  const [tab, setTab] = useState<Tab>("templates");
  const [business, setBusiness] = useState("");
  const [email, setEmail] = useState<PublicEmail | null>(null);
  useEffect(() => {
    api<Settings>("/api/settings").then((s) => setBusiness(s.businessName));
    api<PublicEmail>("/api/email").then(setEmail);
  }, []);

  return (
    <div className="mx-auto max-w-6xl px-6 py-10">
      <PageHeader title="Email" description="Reusable emails for automations, newsletters and sequences." />
      {email && !email.ready && (
        <p className="mb-5 rounded-xl border border-line bg-panel px-4 py-3 text-[13px]">
          Email isn&rsquo;t set up yet, so nothing can be sent.{" "}
          <Link href="/settings#email" className="font-medium underline">
            Set up email
          </Link>
        </p>
      )}
      {email?.ready && email.siteIsLocal && (
        <p className="mb-5 rounded-xl border border-line bg-panel px-4 py-3 text-[13px]">
          Links in your emails, including unsubscribe, point to {email.site}. Only this computer can open that. Before you email customers, put the app online and enter its https address in{" "}
          <Link href="/settings#booking" className="font-medium underline">
            Settings
          </Link>
          .
        </p>
      )}
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[
          { id: "templates", label: "Templates" },
          { id: "campaigns", label: "Campaigns" },
          { id: "sequences", label: "Sequences" },
        ]} />
      <div className="pt-5">{tab === "templates" && <Templates business={business} />}
        {tab === "campaigns" && <Campaigns />}
        {tab === "sequences" && <Sequences />}</div>
    </div>
  );
}
