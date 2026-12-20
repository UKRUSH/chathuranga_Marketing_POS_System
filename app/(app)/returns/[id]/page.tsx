import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Ban } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ActionButton } from "@/components/action-button";
import { DocFacts, DocFooter, FactWithNote, DocHeader, DocNote, DocSignatures, DocStamp } from "@/components/print-document";
import { PrintButton, PrintPage, PrintPortal } from "@/components/print-portal";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { getMyTeam } from "@/lib/data/delivery";
import { firstParam } from "@/lib/data/search";
import { getReturn, teamPeople } from "@/lib/data/vehicle-stock";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { formatQty, qtyTotal, roundQty } from "@/lib/products";
import { cn } from "@/lib/utils";
import { canUseVehicleStock, DISCREPANCY_RESOLUTIONS, RETURN_STATUS } from "@/lib/vehicle-stock-labels";
import { cancelReturn } from "../actions";
import { CheckForm } from "./check-form";

export const metadata: Metadata = { title: "Return" };

type Props = PageProps<"/returns/[id]">;

export default function ReturnPage({ params, searchParams }: Props) {
  return (
    <div className="grid gap-6">
      <Link href="/returns" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Returns
      </Link>
      <Suspense
        fallback={
          <div className="grid gap-6">
            <Skeleton className="h-32 rounded-xl" />
            <CardSkeleton className="min-h-80" />
          </div>
        }
      >
        <Return params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Return({ params, searchParams }: Props) {
  const user = await requireUser();
  if (!canUseVehicleStock(user.role)) return <AccessDenied />;
  const { id } = await params;
  const sp = await searchParams;
  const data = await getReturn(id, user);
  if (!data) notFound();
  const { ret, team, vehicle, items, discrepancies, deliveriesOut } = data;
  const status = RETURN_STATUS[ret.status];
  const pending = ret.status === "pending";
  const posted = ret.status === "posted";
  const checker = can(user.role, "returns.manage");
  const mine = !checker && (await getMyTeam(user))?.teamId === ret.teamId;
  const people = pending && checker ? await teamPeople(ret.teamId) : [];

  return (
    <>
      {firstParam(sp.declared) && <Alert variant="success" title="Return sent">Hand the goods to Inventory. They&apos;ll count them and post the return.</Alert>}
      {pending && deliveriesOut > 0 && <Alert variant="warning">{deliveriesOut} deliveries are still out on this vehicle — they must be recorded before the return can be posted.</Alert>}

      <div className="surface animate-in flex flex-col gap-4 rounded-xl p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="grid gap-1">
          <p className="text-xs font-bold tracking-wider text-primary uppercase">End-of-day return</p>
          <h1 className="flex flex-wrap items-center gap-3 font-mono text-2xl font-extrabold tracking-tight">
            {ret.number} <Badge variant={status.variant}>{status.label}</Badge>
          </h1>
          <p className="text-sm text-subtle">
            {team.name} ·{" "}
            <Link href={`/vehicles/${vehicle.id}/stock`} className="font-mono hover:text-primary">
              {vehicle.registrationNo}
            </Link>{" "}
            · {formatDate(ret.returnDate)} · declared by {ret.declaredByName ?? "—"} {formatDateTime(ret.createdAt)}
            {ret.checkedByName && ` · ${posted ? "checked" : ret.status} by ${ret.checkedByName} ${formatDateTime(ret.checkedAt)}`}
          </p>
          {ret.notes && <p className="text-sm">Team&apos;s note: {ret.notes}</p>}
          {ret.checkNote && <p className="text-sm">Inventory note: {ret.checkNote}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {pending && (mine || checker) && (
            <ActionButton
              variant="destructive-outline"
              action={cancelReturn.bind(null, ret.id)}
              confirm={{ title: `Cancel ${ret.number}?`, description: "The stock stays on the vehicle. Declare again when ready.", confirmLabel: "Cancel return", destructive: true }}
            >
              <Ban /> Cancel
            </ActionButton>
          )}
          <PrintButton label="Return sheet" />
        </div>
      </div>

      {pending && checker ? (
        <CheckForm
          id={ret.id}
          people={people}
          lines={items.map(({ item, name, sku, unit, onVehicle }) => ({
            itemId: item.id,
            name,
            sku,
            unit,
            expected: onVehicle,
            declaredGood: item.declaredQuantity,
            declaredDamaged: item.declaredDamaged,
          }))}
        />
      ) : (
        <Card className="animate-in overflow-hidden">
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Product</TH>
                <TH className="text-right">Expected</TH>
                <TH className="text-right">Team says</TH>
                {posted && <TH className="text-right">Counted</TH>}
                {posted && <TH className="text-right">Difference</TH>}
              </TR>
            </THead>
            <TBody>
              {items.map(({ item, name, sku, unit, onVehicle }) => {
                const expected = posted ? item.expectedQuantity : onVehicle;
                const counted = roundQty((item.countedQuantity ?? 0) + (item.countedDamaged ?? 0));
                const diff = roundQty(counted - expected);
                return (
                  <TR key={item.id}>
                    <TD>
                      <div className="grid leading-tight">
                        <span className="font-semibold">{name}</span>
                        <span className="font-mono text-xs text-subtle">{sku}</span>
                      </div>
                    </TD>
                    <TD className="text-right tabular-nums">{formatQty(expected, unit)}</TD>
                    <TD className="text-right text-subtle tabular-nums">
                      {formatQty(item.declaredQuantity)}
                      {item.declaredDamaged > 0 && ` + ${formatQty(item.declaredDamaged)} dmg`}
                    </TD>
                    {posted && (
                      <TD className="text-right font-semibold tabular-nums">
                        {formatQty(item.countedQuantity)}
                        {(item.countedDamaged ?? 0) > 0 && <span className="text-xs text-subtle"> + {formatQty(item.countedDamaged)} dmg</span>}
                      </TD>
                    )}
                    {posted && (
                      <TD className={cn("text-right font-bold tabular-nums", diff ? (diff < 0 ? "text-destructive" : "text-success") : "text-subtle")}>
                        {diff === 0 ? "OK" : `${diff > 0 ? "+" : "−"}${formatQty(Math.abs(diff))}`}
                      </TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}

      {discrepancies.length > 0 && (
        <Card className="animate-in overflow-hidden">
          <CardHeader className="pb-4 sm:pb-4">
            <CardTitle>Discrepancies</CardTitle>
            <CardDescription>
              Resolve them under{" "}
              <Link href="/returns/discrepancies" className="font-semibold text-primary hover:underline">
                Discrepancies
              </Link>
              .
            </CardDescription>
          </CardHeader>
          <Table>
            <THead>
              <TR className="hover:bg-transparent">
                <TH>Number</TH>
                <TH>Product</TH>
                <TH className="text-right">Quantity</TH>
                <TH className="text-right">Value</TH>
                <TH>Responsible</TH>
                <TH>Resolution</TH>
              </TR>
            </THead>
            <TBody>
              {discrepancies.map(({ discrepancy: x, name, unit, responsibleName }) => (
                <TR key={x.id}>
                  <TD className="font-mono text-sm font-semibold">{x.number}</TD>
                  <TD>{name}</TD>
                  <TD className={cn("text-right font-semibold tabular-nums", x.quantity < 0 ? "text-destructive" : "text-success")}>
                    {x.quantity > 0 ? "+" : "−"}
                    {formatQty(Math.abs(x.quantity), unit)}
                  </TD>
                  <TD className="text-right tabular-nums">{formatMoney(x.value)}</TD>
                  <TD className="text-sm">{responsibleName ?? "—"}</TD>
                  <TD>{x.resolution ? <Badge variant="success">{DISCREPANCY_RESOLUTIONS[x.resolution].label}</Badge> : <Badge variant="warning">Open</Badge>}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}

      <PrintPortal>
        <PrintPage>
          {ret.status === "cancelled" && <DocStamp label="Cancelled" tone="grey" />}
          {ret.status === "rejected" && <DocStamp label="Rejected" />}
          <DocHeader title="End-of-day vehicle return" number={ret.number} status={status.label} lines={[`Return date ${formatDate(ret.returnDate)}`]} />
          <DocFacts
            columns={4}
            facts={[
              ["Team", team.name],
              ["Vehicle", vehicle.registrationNo],
              ["Declared by", <FactWithNote key="d" main={ret.declaredByName ?? "—"} note={formatDateTime(ret.createdAt)} />],
              ["Checked by", ret.checkedByName ? <FactWithNote key="c" main={ret.checkedByName} note={formatDateTime(ret.checkedAt)} /> : "Not checked yet"],
            ]}
          />
          <table className="doc-table">
            <thead>
              <tr>
                <th className="idx">#</th>
                <th>Product</th>
                <th className="num wrap">Expected</th>
                <th className="num wrap">Declared good</th>
                <th className="num wrap">Declared damaged</th>
                <th className="num wrap">Counted good</th>
                <th className="num wrap">Counted damaged</th>
                {posted && <th className="num wrap">Difference</th>}
              </tr>
            </thead>
            <tbody>
              {items.map(({ item, name, sku, unit, onVehicle }, i) => {
                const expected = posted ? item.expectedQuantity : onVehicle;
                const diff = roundQty((item.countedQuantity ?? 0) + (item.countedDamaged ?? 0) - expected);
                return (
                  <tr key={item.id}>
                    <td className="idx">{i + 1}</td>
                    <td>
                      <span className="font-semibold">{name}</span>
                      <span className="sub font-mono">{sku}</span>
                    </td>
                    <td className="num">{formatQty(expected, unit)}</td>
                    <td className="num">{formatQty(item.declaredQuantity)}</td>
                    <td className="num">{item.declaredDamaged ? formatQty(item.declaredDamaged) : "—"}</td>
                    <td className={posted ? "num font-semibold" : "num box"}>{posted ? formatQty(item.countedQuantity) : ""}</td>
                    <td className={posted ? "num" : "num box"}>{posted ? (item.countedDamaged ? formatQty(item.countedDamaged) : "—") : ""}</td>
                    {posted && <td className="num font-bold">{diff ? `${diff > 0 ? "+" : "−"}${formatQty(Math.abs(diff))}` : "OK"}</td>}
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td>
                  {items.length} product{items.length === 1 ? "" : "s"}
                </td>
                <td className="num">{qtyTotal(items, ({ item, onVehicle }) => (posted ? item.expectedQuantity : onVehicle), ({ unit }) => unit)}</td>
                <td className="num">{qtyTotal(items, ({ item }) => item.declaredQuantity, ({ unit }) => unit)}</td>
                <td className="num">{qtyTotal(items, ({ item }) => item.declaredDamaged ?? 0, ({ unit }) => unit)}</td>
                <td className="num">{posted ? qtyTotal(items, ({ item }) => item.countedQuantity ?? 0, ({ unit }) => unit) : ""}</td>
                <td className="num">{posted ? qtyTotal(items, ({ item }) => item.countedDamaged ?? 0, ({ unit }) => unit) : ""}</td>
                {posted && <td />}
              </tr>
            </tfoot>
          </table>
          {discrepancies.length > 0 && (
            <>
              <p className="mt-5 mb-1.5 text-[8pt] font-bold tracking-wider uppercase">Differences recorded</p>
              <table className="doc-table">
                <thead>
                  <tr>
                    <th>Number</th>
                    <th>Product</th>
                    <th className="num">Quantity</th>
                    <th className="num">Value</th>
                    <th>Responsible</th>
                    <th>Resolution</th>
                  </tr>
                </thead>
                <tbody>
                  {discrepancies.map(({ discrepancy: x, name, unit, responsibleName }) => (
                    <tr key={x.id}>
                      <td className="font-mono font-semibold">{x.number}</td>
                      <td>{name}</td>
                      <td className="num font-semibold">
                        {x.quantity > 0 ? "+" : "−"}
                        {formatQty(Math.abs(x.quantity), unit)} {x.quantity < 0 ? "short" : "over"}
                      </td>
                      <td className="num">{formatMoney(x.value)}</td>
                      <td>{responsibleName ?? "—"}</td>
                      <td>{x.resolution ? DISCREPANCY_RESOLUTIONS[x.resolution].label : "Open"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {ret.notes && <DocNote label="Team's note">{ret.notes}</DocNote>}
          {ret.checkNote && <DocNote label="Inventory note">{ret.checkNote}</DocNote>}
          <DocSignatures items={[{ label: "Returned / declared by", name: ret.declaredByName }, { label: "Counted by (inventory)", name: ret.checkedByName }]} />
          <DocFooter />
        </PrintPage>
      </PrintPortal>
    </>
  );
}
