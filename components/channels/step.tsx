import { CircleAlert, CircleCheck } from "lucide-react";
import type { ReactNode } from "react";
import { cx } from "@/components/ui";

/** One numbered step in a channel's setup. */
export function Step({ n, title, state, children }: { n: number; title: string; state: "done" | "now" | "later" | "problem"; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span
        aria-hidden
        className={cx(
          "grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold",
          state === "done" ? "text-ok" : state === "problem" ? "text-danger" : state === "now" ? "bg-primary text-primary-text" : "border border-line-strong text-muted",
        )}
      >
        {state === "done" ? <CircleCheck size={22} /> : state === "problem" ? <CircleAlert size={22} /> : n}
      </span>
      <div className="min-w-0 flex-1 space-y-3">
        <h3 className="pt-0.5 font-medium">{title}</h3>
        {children}
      </div>
    </li>
  );
}
