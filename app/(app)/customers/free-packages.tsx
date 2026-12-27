import Link from "next/link";
import { CheckCircle2, Clock3, Gift, Package } from "lucide-react";
import { formatDate } from "@/lib/format";
import { formatQty } from "@/lib/products";
import type { customerPackageStates } from "@/lib/sample-rewards";
import { ReleaseGift } from "./release-gift";

type State = Awaited<ReturnType<typeof customerPackageStates>>[number];

function Status({gift}:{gift:State["gifts"][number]}) {
  const base = "inline-flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-xs font-bold whitespace-nowrap";
  if (gift.releasedAt) return <span className={base+" bg-foreground/5 text-subtle"}><CheckCircle2 size={15}/> Free Package Issued</span>;
  return gift.ready
    ? <span className={base+" bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100"}><Gift size={15}/> Free Package Ready</span>
    : <span className={base+" bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-100"}><Clock3 size={15}/> Free Package Pending</span>;
}

export function PackageSummary({state}:{state:State}) {
  if (!state.gifts.length && !state.issued.length) return <span className="text-xs text-subtle">No free package</span>;
  return <Link href={"/customers/"+state.customerId+"#free-packages"} className="relative z-10 grid gap-2 text-xs">
    {state.gifts.map(g=><span key={g.id} className="grid gap-1">
      <Status gift={g}/><strong className="font-mono text-primary">{g.number}</strong>
    </span>)}
    {state.issued.map(s=><span key={s.id} className="grid gap-1">
      <strong className="flex items-center gap-1 text-primary"><Package size={15}/>Sample issued</strong>
      <span className="whitespace-nowrap text-subtle">SMP-{s.number} / {s.orderNumber ?? "No order yet"}</span>
    </span>)}
  </Link>;
}

export function PackageHistory({state,manage}:{state:State;manage:boolean}) {
  return <section id="free-packages" className="surface grid scroll-mt-24 gap-3 rounded-xl p-5 text-sm">
    <h2 className="flex items-center gap-2 text-base font-bold"><Gift className="size-5 text-primary"/> Free Packages</h2>
    {!state.gifts.length && !state.samples.length && <p className="text-subtle">No free package recorded for this customer.</p>}
    {state.gifts.map(g=><div key={g.id} className="grid gap-3 rounded-lg border border-border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-subtle">Order ID</span>
          <Link className="font-mono font-bold text-primary hover:underline" href={"/orders/"+g.orderId}>{g.number}</Link>
          {g.plan && <span>{g.plan}</span>}
        </div>
        <Status gift={g}/>
      </div>
      <div><strong>{g.name}</strong>
        <p className="text-subtle">{g.lines.map(l=>l.name+" x "+formatQty(l.quantity,l.unit)).join(", ")}</p>
      </div>
      {g.releasedAt ? <p>Issued on {formatDate(g.releasedAt)}</p> : g.ready ?
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span>Paid in full. One free package is ready.</span>
          {manage && <ReleaseGift id={g.id} number={g.number}/>}
        </div> : <p>{g.plan?"One free package is due after the final payment is confirmed.":"An active installment plan is required."}</p>}
    </div>)}
    {state.samples.map(s=><div key={s.id} className="surface-muted flex flex-wrap items-start justify-between gap-3 rounded-lg p-4">
      <div className="grid gap-1">
        <strong className="text-primary">Sample SMP-{s.number} / issued {formatDate(s.issuedAt)}{s.orderNumber ? " / "+s.orderNumber : ""}</strong>
        <span className="font-medium">{s.name}</span>
        <ul className="text-xs">
          {s.lines.map(l=><li key={l.productId} className="flex items-center gap-1.5">
            {s.deliveredAt ? <CheckCircle2 size={13} className="text-success"/> : <Clock3 size={13} className="text-subtle"/>}
            {l.name} × {formatQty(l.quantity,l.unit)} <span className="text-subtle">— {s.deliveredAt ? "delivered" : s.status==="returned" ? "returned" : "not delivered yet"}</span>
          </li>)}
        </ul>
        <p className={s.deliveredAt ? "text-success" : "text-subtle"}>
          {s.deliveredAt ? `Delivered ${formatDate(s.deliveredAt)} to ${s.receiverName ?? "—"} (by ${s.deliveredBy ?? "—"})` : s.status==="returned" ? "Returned." : "Not delivered to the customer yet."}
        </p>
      </div>
      {manage && <Link href={"/samples?id="+s.id} className="font-semibold text-primary hover:underline">View sample</Link>}
    </div>)}
  </section>;
}
