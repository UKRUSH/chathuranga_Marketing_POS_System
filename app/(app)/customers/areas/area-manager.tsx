"use client";

import { useEffect, useMemo, useState } from "react";
import { MapPin, MapPinPlus, Pencil, Power, PowerOff, Save } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useFormAction } from "@/lib/use-form-action";
import { saveArea, setAreaActive } from "./actions";

export type AreaView = { id: string; name: string; description: string | null; isActive: boolean; customerCount: number };

export function AreaManager({ areas, canManage }: { areas: AreaView[]; canManage: boolean }) {
  const [editing, setEditing] = useState<AreaView | "new" | null>(null);
  return (
    <Card className="animate-in overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4 sm:p-5">
        <p className="text-sm text-subtle">Areas group customers and orders by route. Delivery teams cover areas (Part 5).</p>
        {canManage && (
          <Button onClick={() => setEditing("new")}>
            <MapPinPlus /> New area
          </Button>
        )}
      </div>
      {areas.length === 0 ? (
        <EmptyState icon={MapPin} title="No areas yet" description="Add the towns or routes your vehicles cover, e.g. Malabe, Kaduwela, Battaramulla." />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Area</TH>
              <TH className="text-right">Customers</TH>
              <TH>Status</TH>
              {canManage && (
                <TH className="text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              )}
            </TR>
          </THead>
          <TBody>
            {areas.map((a) => (
              <TR key={a.id}>
                <TD>
                  <div className="grid leading-tight">
                    <span className="font-semibold">{a.name}</span>
                    {a.description && <span className="text-xs text-subtle">{a.description}</span>}
                  </div>
                </TD>
                <TD className="text-right tabular-nums">{a.customerCount}</TD>
                <TD>
                  <Badge variant={a.isActive ? "success" : "muted"}>{a.isActive ? "Active" : "Inactive"}</Badge>
                </TD>
                {canManage && (
                  <TD>
                    <div className="flex justify-end gap-1.5">
                      <Button variant="ghost" size="sm" onClick={() => setEditing(a)}>
                        <Pencil /> Edit
                      </Button>
                      <ActionButton variant="ghost" action={setAreaActive.bind(null, a.id, !a.isActive)}>
                        {a.isActive ? <PowerOff /> : <Power />} {a.isActive ? "Deactivate" : "Activate"}
                      </ActionButton>
                    </div>
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      {editing && <AreaDialog key={editing === "new" ? "new" : editing.id} area={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function AreaDialog({ area, onClose }: { area: AreaView | null; onClose: () => void }) {
  const action = useMemo(() => saveArea.bind(null, area?.id ?? null), [area]);
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  useEffect(() => {
    if (state.status === "success") {
      if (state.message) toast.success(state.message);
      onClose();
    }
  }, [state, onClose]);
  return (
    <Dialog open onClose={onClose} title={area ? `Edit "${area.name}"` : "New area"}>
      <form key={formKey} action={formAction} className="grid gap-4" noValidate>
        {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}
        <Field id="area-name" label="Name" error={errors.name} required>
          <Input id="area-name" name="name" defaultValue={state.values?.name ?? area?.name ?? ""} autoFocus aria-invalid={!!errors.name} />
        </Field>
        <Field id="area-description" label="Description" error={errors.description}>
          <Textarea id="area-description" name="description" rows={2} defaultValue={state.values?.description ?? area?.description ?? ""} className="min-h-16" placeholder="e.g. Malabe town, Thalahena, Pittugala" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <SubmitButton pending={pending} pendingText="Saving…">
            <Save /> {area ? "Save" : "Create"}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
