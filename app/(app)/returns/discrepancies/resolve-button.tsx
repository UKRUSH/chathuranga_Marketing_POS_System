"use client";

import { useState, useTransition } from "react";
import { CircleCheck, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Select, Textarea } from "@/components/ui/input";
import { DISCREPANCY_RESOLUTIONS } from "@/lib/vehicle-stock-labels";
import { resolveDiscrepancy } from "../actions";

export function ResolveButton({
  id,
  number,
  summary,
  shortage,
  responsibleId,
  people,
}: {
  id: string;
  number: string;
  summary: string;
  shortage: boolean;
  responsibleId: string | null;
  people: { id: string; fullName: string }[];
}) {
  const options = Object.entries(DISCREPANCY_RESOLUTIONS).filter(([, r]) => r.for === (shortage ? "shortage" : "surplus"));
  const [open, setOpen] = useState(false);
  const [resolution, setResolution] = useState(shortage ? "" : "accepted");
  const [note, setNote] = useState("");
  const [person, setPerson] = useState(responsibleId ?? "");
  const [pending, start] = useTransition();

  function submit() {
    start(async () => {
      const result = await resolveDiscrepancy(id, resolution, note, person);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setOpen(false);
    });
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <CircleCheck /> Resolve
      </Button>
      <Dialog open={open} onClose={() => !pending && setOpen(false)} title={`Resolve ${number}`} description={summary}>
        <div className="grid gap-4">
          <Field id={`res-${id}`} label="Resolution" required hint={resolution ? DISCREPANCY_RESOLUTIONS[resolution as keyof typeof DISCREPANCY_RESOLUTIONS].hint : undefined}>
            <Select id={`res-${id}`} value={resolution} onChange={(e) => setResolution(e.target.value)} autoFocus>
              {shortage && <option value="">— Choose —</option>}
              {options.map(([value, r]) => (
                <option key={value} value={value}>
                  {r.label}
                </option>
              ))}
            </Select>
          </Field>
          {resolution === "charge_employee" && (
            <Field id={`person-${id}`} label="Charge to" required>
              <Select id={`person-${id}`} value={person} onChange={(e) => setPerson(e.target.value)}>
                <option value="">— Choose —</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field id={`note-${id}`} label="Note" required={resolution === "write_off"}>
            <Textarea id={`note-${id}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} className="min-h-16" />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pending || !resolution || (resolution === "write_off" && !note.trim()) || (resolution === "charge_employee" && !person)}>
              {pending && <LoaderCircle className="animate-spin" />} Save
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
