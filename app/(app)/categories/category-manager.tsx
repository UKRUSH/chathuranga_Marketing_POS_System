"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import Link from "next/link";
import {
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderTree,
  Pencil,
  Power,
  PowerOff,
  Save,
  Search,
  SearchX,
  X,
} from "lucide-react";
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
import { useFormAction } from "@/lib/use-form-action";
import { cn } from "@/lib/utils";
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

type Editing = { mode: "create"; parentId?: string } | { mode: "edit"; category: CategoryView } | null;
type StatusFilter = "all" | "active" | "inactive";
type Node = CategoryView & { children: CategoryView[]; totalActive: number };

/** Stable 0–359 hue from a name, so each main category keeps its colour. */
function hueFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

export function CategoryManager({ categories, canManage }: { categories: CategoryView[]; canManage: boolean }) {
  const [editing, setEditing] = useState<Editing>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const topLevel = useMemo(() => categories.filter((c) => !c.parentId), [categories]);

  const tree: Node[] = useMemo(
    () =>
      topLevel.map((p) => {
        const children = categories.filter((c) => c.parentId === p.id);
        return { ...p, children, totalActive: p.activeProductCount + children.reduce((n, c) => n + c.activeProductCount, 0) };
      }),
    [categories, topLevel],
  );
  const maxTotal = Math.max(1, ...tree.map((n) => n.totalActive));

  // Search + status filter: a main category shows when it or any sub-category matches.
  const q = query.trim().toLowerCase();
  const statusOk = (c: CategoryView) => status === "all" || (status === "active" ? c.isActive : !c.isActive);
  const textOk = (c: CategoryView) => !q || c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q);
  const visible = tree.flatMap((node) => {
    const selfMatch = statusOk(node) && textOk(node);
    const kids = node.children.filter((c) => statusOk(c) && textOk(c));
    if (!selfMatch && !kids.length) return [];
    // A matching main category shows all its sub-categories (within the status filter).
    return [{ node, children: selfMatch ? node.children.filter(statusOk) : kids }];
  });

  const withChildren = tree.filter((n) => n.children.length).map((n) => n.id);
  const allCollapsed = withChildren.length > 0 && withChildren.every((id) => collapsed.has(id));
  const toggle = (id: string) =>
    setCollapsed((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const counts = {
    all: categories.length,
    active: categories.filter((c) => c.isActive).length,
    inactive: categories.filter((c) => !c.isActive).length,
  };

  return (
    <Card className="animate-in overflow-hidden">
      <div className="cat-toolbar flex flex-col gap-3 border-b border-border p-4 sm:p-5 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search categories…"
            aria-label="Search categories"
            className="pl-11"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-surface p-0.5" role="group" aria-label="Status">
            {(["all", "active", "inactive"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                aria-pressed={status === s}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold capitalize transition-colors",
                  status === s ? "bg-foreground text-background shadow-sm" : "text-subtle hover:bg-accent hover:text-foreground",
                )}
              >
                {s}
                <span className={cn("text-[11px] tabular-nums", status === s ? "opacity-70" : "opacity-60")}>{counts[s]}</span>
              </button>
            ))}
          </div>
          {withChildren.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(withChildren))}>
              {allCollapsed ? <ChevronsUpDown /> : <ChevronsDownUp />}
              {allCollapsed ? "Expand all" : "Collapse all"}
            </Button>
          )}
          {canManage && (
            <Button size="sm" onClick={() => setEditing({ mode: "create" })}>
              <FolderPlus /> New category
            </Button>
          )}
        </div>
      </div>

      {categories.length === 0 ? (
        <EmptyState
          icon={FolderTree}
          title="No categories yet"
          description="Products are grouped into categories. Create the first one to start adding products."
          action={
            canManage ? (
              <Button size="sm" onClick={() => setEditing({ mode: "create" })}>
                <FolderPlus /> New category
              </Button>
            ) : undefined
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={SearchX}
          title="No categories match"
          description="Try another name, or show all statuses."
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setQuery("");
                setStatus("all");
              }}
            >
              Clear search
            </Button>
          }
        />
      ) : (
        <>
          <div className="hidden grid-cols-[1fr_11rem_6rem_auto] items-center gap-4 border-b border-border bg-canvas/70 px-5 py-2.5 text-[11px] font-semibold tracking-[0.06em] text-subtle uppercase md:grid">
            <span>Category</span>
            <span>Active products</span>
            <span>Status</span>
            {canManage && <span className="w-[13.5rem] text-right">Actions</span>}
          </div>
          <ul className="cat-tree divide-y divide-border">
            {visible.map(({ node, children }, i) => {
              const open = !collapsed.has(node.id) || (!!q && children.length > 0);
              return (
                <li key={node.id} className="cat-node" style={{ "--i": i, "--cat-hue": hueFor(node.name) } as CSSProperties} data-inactive={node.isActive ? undefined : ""}>
                  <CategoryRow
                    category={node}
                    total={node.totalActive}
                    totalInactive={node.productCount - node.activeProductCount + node.children.reduce((n, c) => n + c.productCount - c.activeProductCount, 0)}
                    max={maxTotal}
                    subCount={node.children.length}
                    open={open}
                    onToggle={node.children.length ? () => toggle(node.id) : undefined}
                    canManage={canManage}
                    onEdit={() => setEditing({ mode: "edit", category: node })}
                    onAddSub={node.isActive ? () => setEditing({ mode: "create", parentId: node.id }) : undefined}
                    query={q}
                  />
                  {children.length > 0 && (
                    <div className="cat-children-wrap" data-open={open ? "" : undefined} inert={!open}>
                      <ul className="cat-children" id={`cat-children-${node.id}`}>
                        {children.map((c) => (
                          <li key={c.id} className="cat-child" data-inactive={c.isActive ? undefined : ""}>
                            <CategoryRow
                              category={c}
                              total={c.activeProductCount}
                              totalInactive={c.productCount - c.activeProductCount}
                              max={maxTotal}
                              canManage={canManage}
                              onEdit={() => setEditing({ mode: "edit", category: c })}
                              query={q}
                              child
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {editing && (
        <CategoryDialog
          key={editing.mode === "edit" ? editing.category.id : `create-${editing.parentId ?? ""}`}
          editing={editing}
          parents={topLevel}
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

/** Highlights the search term inside a name. */
function Highlight({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const at = text.toLowerCase().indexOf(query);
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="cat-mark">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

function CategoryRow({
  category: c,
  total,
  totalInactive,
  max,
  subCount,
  open,
  onToggle,
  canManage,
  onEdit,
  onAddSub,
  query,
  child,
}: {
  category: CategoryView;
  total: number;
  totalInactive: number;
  max: number;
  subCount?: number;
  open?: boolean;
  onToggle?: () => void;
  canManage: boolean;
  onEdit: () => void;
  onAddSub?: () => void;
  query: string;
  child?: boolean;
}) {
  const share = Math.round((total / max) * 100);
  // On narrow screens the columns stack; indent them to line up with the name.
  const indent = child ? "pl-[2.75rem]" : "pl-[5.75rem]";
  return (
    <div className={cn("cat-row grid items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-5 md:grid-cols-[1fr_11rem_6rem_auto]", child && "cat-row-child")}>
      <div className="flex min-w-0 items-center gap-3">
        {!child &&
          (onToggle ? (
            <button
              type="button"
              onClick={onToggle}
              aria-expanded={open}
              aria-controls={`cat-children-${c.id}`}
              aria-label={open ? `Collapse ${c.name}` : `Expand ${c.name}`}
              className="cat-toggle flex size-7 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-accent hover:text-foreground"
              data-open={open ? "" : undefined}
            >
              <ChevronRight className="size-4" />
            </button>
          ) : (
            <span className="size-7 shrink-0" aria-hidden />
          ))}
        <span className={cn("cat-icon flex shrink-0 items-center justify-center rounded-lg", child ? "size-8" : "size-10")} aria-hidden>
          {child ? <Folder className="size-4" /> : subCount ? <FolderTree className="size-5" /> : <FolderOpen className="size-5" />}
        </span>
        <div className="grid min-w-0 gap-0.5">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <Link href={`/products?category=${c.id}`} className={cn("truncate font-semibold hover:text-primary", child ? "text-sm" : "text-[15px]")}>
              <Highlight text={c.name} query={query} />
            </Link>
            {!child && subCount ? (
              <span className="text-[11px] font-medium text-subtle">
                {subCount} sub-categor{subCount === 1 ? "y" : "ies"}
              </span>
            ) : null}
          </span>
          {c.description && <span className="line-clamp-1 text-xs text-subtle">{c.description}</span>}
        </div>
      </div>

      <div className={cn("grid gap-1 md:pl-0", indent)} title={`${total} active products${totalInactive ? `, ${totalInactive} inactive` : ""}`}>
        <span className="flex items-baseline gap-1.5 text-sm">
          <span className="font-semibold tabular-nums">{total}</span>
          <span className="text-xs text-subtle">
            {total === 1 ? "product" : "products"}
            {totalInactive > 0 && ` · +${totalInactive} inactive`}
          </span>
        </span>
        <span className="cat-bar" aria-hidden>
          <span style={{ width: `${total ? Math.max(share, 3) : 0}%` }} />
        </span>
      </div>

      <div className={cn("md:pl-0", indent)}>
        <Badge variant={c.isActive ? "success" : "muted"}>{c.isActive ? "Active" : "Inactive"}</Badge>
      </div>

      {canManage && (
        <div className={cn("cat-actions flex flex-wrap justify-start gap-1 md:w-[13.5rem] md:justify-end md:pl-0", indent)}>
          {onAddSub && (
            <Button variant="ghost" size="icon-sm" onClick={onAddSub} title={`Add a sub-category to ${c.name}`} aria-label={`Add a sub-category to ${c.name}`}>
              <FolderPlus />
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={onEdit}>
            <Pencil /> Edit
          </Button>
          {c.isActive ? (
            <ActionButton
              variant="ghost"
              action={setCategoryActive.bind(null, c.id, false)}
              confirm={{
                title: `Deactivate "${c.name}"?`,
                description: "It won't be offered for new products. Products already in it stay in it and keep selling.",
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
      )}
    </div>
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
  const v = (key: "name" | "description") => state.values?.[key] ?? (current ? (current[key] ?? "") : "");
  const nameOf = (id: string | null | undefined) => (id ? (parents.find((p) => p.id === id)?.name ?? "") : "");
  // Controlled, so it keeps what was typed across the form remount after an error.
  const [parent, setParent] = useState(() => nameOf(current ? current.parentId : editing.mode === "create" ? editing.parentId : null));

  useEffect(() => {
    if (state.status === "success") {
      if (state.message) toast.success(state.message);
      onClose();
    }
  }, [state, onClose]);

  const parentChoices = parents.filter((p) => p.id !== current?.id && p.isActive);
  const typed = parent.trim();
  const match = typed ? parents.find((p) => p.name.toLowerCase() === typed.toLowerCase()) : undefined;
  const parentHint = !typed ? (
    "Leave empty for a main category, or pick or type the main category it belongs to"
  ) : match ? (
    match.isActive ? (
      <>
        Goes inside <strong className="font-semibold text-foreground">{match.name}</strong>
      </>
    ) : (
      <>
        <strong className="font-semibold text-foreground">{match.name}</strong> is inactive. Activate it first or choose another
      </>
    )
  ) : (
    <>
      New main category <strong className="font-semibold text-primary">“{typed}”</strong> will be created too
    </>
  );

  return (
    <Dialog
      open
      onClose={onClose}
      title={current ? `Edit "${current.name}"` : editing.mode === "create" && editing.parentId ? `New sub-category in "${parents.find((p) => p.id === editing.parentId)?.name ?? ""}"` : "New category"}
    >
      <form key={formKey} action={formAction} className="grid gap-4" noValidate>
        {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}
        <Field id="cat-name" label="Name" error={errors.name} required>
          <Input id="cat-name" name="name" defaultValue={v("name")} autoFocus required aria-invalid={!!errors.name} />
        </Field>
        <Field id="cat-parent" label="Main category" error={errors.parent} hint={parentHint}>
          <div className="relative">
            <Input
              id="cat-parent"
              name="parent"
              list="cat-parent-options"
              value={parent}
              onChange={(e) => setParent(e.target.value)}
              placeholder="Type or pick, e.g. Electronics"
              autoComplete="off"
              maxLength={80}
              aria-invalid={!!errors.parent}
              aria-describedby={errors.parent ? "cat-parent-error" : "cat-parent-hint"}
              className={cn(parent && "pr-10")}
            />
            {parent && (
              <button
                type="button"
                onClick={() => setParent("")}
                aria-label="Clear main category"
                className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-subtle hover:bg-accent hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          <datalist id="cat-parent-options">
            {parentChoices.map((p) => (
              <option key={p.id} value={p.name} />
            ))}
          </datalist>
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
