"use client";

import { CalendarCheck, CalendarX, Video } from "lucide-react";
import type { Message } from "@/lib/types";
import { fullLabel, viewerZone } from "./format";

/** The card under an agent's reply when it booked a call. */
export function BookingCard({ booking }: { booking: NonNullable<Message["booking"]> }) {
  const zone = viewerZone();
  const cancelled = booking.status === "cancelled";
  const Icon = cancelled ? CalendarX : CalendarCheck;
  return (
    <div className="mt-1.5 w-full max-w-[78%] rounded-xl border border-line bg-bg p-3 text-[13px] shadow-soft">
      <p className="flex items-center gap-2 font-medium">
        <Icon size={15} className={cancelled ? "text-danger" : "text-success"} />
        {cancelled ? "Call cancelled" : "Call booked"}
      </p>
      <p className={`mt-1 ${cancelled ? "text-faint line-through" : "text-muted"}`}>{fullLabel(booking.start, zone)}</p>
      {booking.meetUrl && !cancelled && (
        <a href={booking.meetUrl} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1.5 font-medium hover:underline">
          <Video size={14} /> Google Meet
        </a>
      )}
    </div>
  );
}
