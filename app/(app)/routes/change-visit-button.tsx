"use client";

import { useState, useTransition } from "react";
import { CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Select } from "@/components/ui/input";
import { formatMonth, formatVisitDate, formatVisitDateLong, monthOf, shiftMonth, visitOnDay } from "@/lib/route-labels";
import { rescheduleRoute } from "./actions";

type Props = { route: string; name: string; today: string; visits: string[] };

export function ChangeVisitButton(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <Button size="sm" variant="outline" className="mr-auto" onClick={() => setOpen(true)}>
      <CalendarDays /> Change date
    </Button>
    {open && <VisitDialog {...props} close={() => setOpen(false)} />}
  </>;
}

function VisitDialog({ route, name, today, visits, close }: Props & { close: () => void }) {
  const scheduled = visits.filter(date => date >= today);
  const [from, setFrom] = useState(scheduled[0] ?? "");
  const [date, setDate] = useState("");
  const [permanent, setPermanent] = useState(false);
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const month = monthOf(date || from || today);
  const day = Number(date.slice(8));

  return <Dialog open onClose={() => !busy && close()} title="Change route date" description={name}>
    <form className="grid gap-4 text-sm" onSubmit={e => {
      e.preventDefault();
      setError("");
      start(async () => {
        try {
          const result = await rescheduleRoute(route, from || null, date, permanent);
          if (result.status === "error") return setError(result.message ?? "Check the route date.");
          toast.success(permanent ? "Monthly route schedule updated." : "Visit saved for " + formatVisitDateLong(date) + ".");
          close();
        } catch {
          setError("Could not save. Refresh the calendar and check the vehicle booking.");
        }
      });
    }}>
      {scheduled.length > 0 ? (
        <label className="grid gap-1">Scheduled visit
          <Select value={from} onChange={e => { setFrom(e.target.value); setError(""); }}>
            {scheduled.map(d => <option key={d} value={d}>{formatVisitDateLong(d)}</option>)}
            <option value="">Add a new visit</option>
          </Select>
        </label>
      ) : <p>No upcoming visit scheduled.</p>}
      <div className="grid gap-1">
        <label htmlFor="new-visit-date" className="font-semibold">New visit date</label>
        <div className="flex gap-2">
          <Input id="new-visit-date" type="date" required min={today}
            value={date} onChange={e => { setDate(e.target.value); setError(""); }} />
          <Button type="button" variant="outline" onClick={() => { setDate(today); setError(""); }}>Today</Button>
        </div>
        <p className="text-xs text-subtle">Choose today or any future date.</p>
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-semibold">Apply change</legend>
        {[false, true].map(repeat => (
          <label key={String(repeat)} className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3 has-checked:border-primary has-checked:bg-primary/5">
            <input type="radio" className="mt-1 accent-primary" name="scope" checked={permanent === repeat} onChange={() => setPermanent(repeat)} />
            <span>
              <strong>{repeat ? "Permanent" : "This visit only"}</strong>
              <span className="block text-xs text-subtle">{repeat
                ? "Repeat monthly from " + formatMonth(month) + ". Shorter months use their last day."
                : "Keep later visits unchanged."}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {date && permanent && <p className="text-xs text-subtle">Upcoming visits: {[0, 1, 2].map(i => formatVisitDate(visitOnDay(shiftMonth(month, i), day))).join(" / ")}</p>}
      {from && <p className="text-xs text-subtle">Orders and deliveries waiting for this visit will move with it.</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" disabled={busy || !date || date < today || (!permanent && date === from)}>{busy ? "Saving..." : "Save date"}</Button>
      </div>
    </form>
  </Dialog>;
}
