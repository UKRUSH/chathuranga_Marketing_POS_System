"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CornerDownRight, FolderPlus, FolderTree, Pencil, Power, PowerOff, Save } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/action-button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { useFormAction } from "@/lib/use-form-action";
import { createCategory, setCategoryActive, updateCategory } from "./actions";

export type CategoryView = {
  id: string;
  name: string;
  parentId: string | null;
  description: string | null;
  isActive: boolean;
  productCount: number;
  activeProductCount: number;
};

type Editing = { mode: "create" } | { mode: "edit"; category: CategoryView } | null;

export function CategoryManager({ categories, canManage }: { categories: CategoryView[]; canManage: boolean }) {
  const [editing, setEditing] = useState<Editing>(null);
  const topLevel = categories.filter((c) => !c.parentId);

  return (
    <Card className="animate-in overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-glass-border p-4 sm:p-5">
        <p className="text-sm text-subtle">
          {categories.length} categor{categories.length === 1 ? "y" : "ies"} · one level of sub-categories
        </p>
        {canManage && (
          <Button onClick={() => setEditing({ mode: "create" })}>
            <FolderPlus /> New category
          </Button>
        )}
      </div>

      {categories.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No categories yet"
          description="Products are grouped into categories. Create the first one to start adding products."
        />
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH>Category</TH>
              <TH className="text-right">Products</TH>
              <TH>Status</TH>
              {canManage && (
                <TH className="text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              )}
            </TR>
          </THead>
          <TBody>
            {categories.map((c) => (
              <TR key={c.id}>
                <TD>
                  <div className={c.parentId ? "flex items-start gap-2 pl-6" : "flex items-start gap-2"}>
                    {c.parentId && <CornerDownRight className="mt-0.5 size-4 shrink-0 text-subtle/60" aria-hidden />}
                    <div className="grid">
                      <Link href={`/products?category=${c.id}`} className="font-semibold hover:text-primary hover:underline">
                        {c.name}
                      </Link>
                      {c.description && <span className="text-xs text-subtle">{c.description}</span>}
                    </div>
                  </div>
                </TD>
                <TD className="text-right tabular-nums">
                  {c.activeProductCount}
                  {c.productCount > c.activeProductCount && (
                    <span className="text-xs text-subtle"> (+{c.productCount - c.activeProductCount} inactive)</span>
                  )}
                </TD>
                <TD>
                  <Badge variant={c.isActive ? "success" : "muted"}>{c.isActive ? "Active" : "Inactive"}</Badge>
                </TD>
                {canManage && (
                  <TD>
                    <div className="flex justify-end gap-1.5">
                      <Button variant="ghost" size="sm" onClick={() => setEditing({ mode: "edit", category: c })}>
                        <Pencil /> Edit
                      </Button>
                      {c.isActive ? (
                        <ActionButton
                          variant="ghost"
                          action={setCategoryActive.bind(null, c.id, false)}
                          confirm={{
                            title: `Deactivate "${c.name}"?`,
                            description:
                              "It won't be offered for new products. Products already in it stay in it and keep selling.",
                            confirmLabel: "Deactivate",
                            destructive: true,
                          }}
                        >
                          <PowerOff /> Deactivate
                        </ActionButton>
                      ) : (
                        <ActionButton variant="ghost" action={setCategoryActive.bind(null, c.id, true)}>
                          <Power /> Activate
                        </ActionButton>
                      )}
                    </div>
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      )}

      {editing && (
        <CategoryDialog
          key={editing.mode === "edit" ? editing.category.id : "create"}
          editing={editing}
          parents={topLevel}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

function CategoryDialog({
  editing,
  parents,
  onClose,
}: {
  editing: NonNullable<Editing>;
  parents: CategoryView[];
  onClose: () => void;
}) {
  const current = editing.mode === "edit" ? editing.category : null;
  const action = useMemo(
    () => (current ? updateCategory.bind(null, current.id) : createCategory),
    [current],
  );
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const v = (key: "name" | "parentId" | "description") =>
    state.values?.[key] ?? (current ? (current[key] ?? "") : "");

  useEffect(() => {
    if (state.status === "success") {
      if (state.message) toast.success(state.message);
      onClose();
    }
  }, [state, onClose]);

  const parentChoices = parents.filter((p) => p.id !== current?.id && (p.isActive || p.id === current?.parentId));

  return (
    <Dialog open onClose={onClose} title={current ? `Edit "${current.name}"` : "New category"}>
      <form key={formKey} action={formAction} className="grid gap-4" noValidate>
        {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}
        <Field id="cat-name" label="Name" error={errors.name} required>
          <Input id="cat-name" name="name" defaultValue={v("name")} autoFocus required aria-invalid={!!errors.name} />
        </Field>
        <Field id="cat-parent" label="Inside" error={errors.parentId} hint="Leave as top-level, or put it inside a main category">
          <Select id="cat-parent" name="parentId" defaultValue={v("parentId")} aria-invalid={!!errors.parentId}>
            <option value="">— Top-level category —</option>
            {parentChoices.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field id="cat-description" label="Description" error={errors.description}>
          <Textarea id="cat-description" name="description" rows={2} defaultValue={v("description")} className="min-h-16" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <SubmitButton pending={pending} pendingText="Saving…">
            <Save /> {current ? "Save" : "Create"}
          </SubmitButton>
        </div>
      </form>
    </Dialog>
  );
}
