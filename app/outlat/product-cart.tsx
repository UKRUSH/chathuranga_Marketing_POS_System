import { useRef } from "react";
import { Banknote, Check, Milk, Minus, Package, PackageSearch, Plus, ReceiptText, Scale, Search, Send, ShoppingBasket, Trash2, Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { OutletLine } from "@/lib/db/schema";
import { formatMoney as money } from "@/lib/format";
import { allowsFraction } from "@/lib/products";

type Product = Omit<OutletLine,"qty"> & { sku:string; balance:number; reorder:number };
type Props = {
  stock:Product[];
  list:Product[];
  cart:OutletLine[];
  setCart:(lines:OutletLine[])=>void;
  query:string;
  setQuery:(value:string)=>void;
  discount:string;
  setDiscount:(value:string)=>void;
  subtotal:number;
  maxDiscount:number;
  lineTotal:(line:OutletLine)=>number;
  busy:boolean;
  destination?:{name:string;address:string};
  onConfirm:()=>void;
};

export function ProductCart({stock,list,cart,setCart,query,setQuery,discount,setDiscount,subtotal,maxDiscount,lineTotal,busy,destination,onConfirm}:Props) {
  const summary = useRef<HTMLFormElement>(null);
  const SummaryIcon = destination ? Truck : ReceiptText;
  const BasketIcon = destination ? Package : ShoppingBasket;
  const products = new Map(stock.map(p=>[p.id,p]));
  const quantities = new Map(cart.map(l=>[l.id,l.qty]));
  const total = Math.round(subtotal*100)-Math.round(Number(discount)*100);
  const invalidDiscount = Number(discount)<0 || Number(discount)>Number(maxDiscount.toFixed(2));

  function changeQty(id:string,qty:number) {
    setCart(cart.map(l=>l.id===id ? {...l,qty} : l));
  }

  return <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_23rem] xl:grid-cols-[minmax(0,1fr)_25rem]">
    <section className="surface min-w-0 rounded-2xl p-4 sm:p-5">
      <div className="mb-4 flex items-center gap-2">
        <h2 className="text-lg font-bold">{destination?"Main inventory":"Products"}</h2>
        <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-semibold">{list.length}</span>
        <span className="ml-auto flex items-center gap-2 text-xs text-subtle">
          <span className="size-2 rounded-full bg-emerald-500"/>In stock
        </span>
      </div>
      <div className="relative mb-4">
        <Search className="pointer-events-none absolute top-3 left-3.5 size-5 text-subtle"/>
        <Input type="search" aria-label="Product search" placeholder="Search name, SKU or barcode" className="h-11 bg-canvas pl-11"
          value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      <div className="grid max-h-[54dvh] grid-cols-2 gap-2 overflow-y-auto p-1 sm:gap-3 md:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3">
        {!list.length && <div className="col-span-full grid justify-items-center gap-2 py-12 text-center">
          <PackageSearch className="size-9 text-subtle"/>
          <p className="font-semibold">{query.trim() ? "No matching products" : "No products in stock"}</p>
          {query && <Button variant="outline" onClick={()=>setQuery("")}>Clear search</Button>}
        </div>}
        {list.map(p=>{
          const qty = quantities.get(p.id);
          const selected = qty!==undefined;
          const low = p.balance<=p.reorder;
          const liquid = ["l","ml","bottle"].includes(p.unit);
          const Icon = liquid ? Milk : allowsFraction(p.unit) ? Scale : Package;
          const tone = liquid ? "bg-teal-500/10 text-teal-600 dark:text-teal-300" : allowsFraction(p.unit)
            ? "bg-violet-500/10 text-violet-600 dark:text-violet-300" : "bg-sky-500/10 text-sky-600 dark:text-sky-300";
          return <button key={p.id} type="button" disabled={busy || (qty??0)>=p.balance || (!selected && cart.length>=100)}
            aria-label={"Add "+p.name+" · "+money(p.price)+" · "+p.balance+" "+p.unit+" available"}
            onClick={()=>{
              const next = Math.min(p.balance,Number(((qty??0)+1).toFixed(3)));
              if (selected) changeQty(p.id,next);
              else setCart([...cart,{id:p.id,name:p.name,unit:p.unit,price:p.price,qty:next}]);
            }}
            className={"flex min-w-0 flex-col gap-2 rounded-xl border p-3 text-left transition hover:border-primary hover:shadow-sm focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-default sm:p-4 "+
              (selected?"border-primary bg-primary/5":"border-border bg-surface")}>
            <span className="flex w-full flex-wrap items-center justify-between gap-1">
              <span className={"grid size-9 place-items-center rounded-xl "+tone}><Icon className="size-5"/></span>
              <span className={"text-xs font-semibold "+(low?"text-amber-700 dark:text-amber-300":"text-subtle")}>
                {low && "Low · "}{p.balance} {p.unit}
              </span>
            </span>
            <span className="w-full flex-1 [overflow-wrap:anywhere]">
              <span className="block text-sm leading-snug font-bold">{p.name}</span>
              <span className="text-xs text-subtle">{p.sku}</span>
            </span>
            <span className="flex w-full flex-wrap items-center justify-between gap-1 border-t border-border pt-2">
              <strong className="text-sm tabular-nums [overflow-wrap:anywhere] sm:text-base">{money(p.price)}</strong>
              <span className="flex min-h-7 items-center gap-1 rounded-lg bg-primary px-1.5 text-xs font-bold text-primary-foreground">
                {selected && qty}{qty===p.balance ? <Check className="size-4"/> : <Plus className="size-4"/>}
              </span>
            </span>
          </button>;
        })}
      </div>
      {cart.length>0 && <Button className="mt-3 h-auto min-h-10 w-full whitespace-normal lg:hidden" variant="secondary" onClick={()=>summary.current?.scrollIntoView({block:"start"})}>
        <BasketIcon/>{destination?"Review dispatch":"View bill"} ({cart.length}) · {invalidDiscount?"Check discount":money(total/100)}
      </Button>}
    </section>

    <form ref={summary} className="surface min-w-0 scroll-mt-4 overflow-hidden rounded-2xl tabular-nums"
      onSubmit={e=>{e.preventDefault(); if (!busy && cart.length && (destination || (total>0 && !invalidDiscount))) onConfirm();}}>
      <header className="bg-gradient-to-br from-slate-950 via-slate-900 to-sky-900 p-5 text-white">
        <div className="flex items-center gap-2">
          <SummaryIcon className="size-5 text-sky-300"/><h2 className="font-semibold">{destination?"Stock dispatch":"New cash bill"}</h2>
          <span className="ml-auto rounded-full bg-white/10 px-3 py-1 text-xs">{cart.length} {cart.length===1?"product":"products"}</span>
        </div>
        {destination ? <div className="mt-4 border-t border-white/15 pt-3 [overflow-wrap:anywhere]">
          <p className="text-xs font-medium text-sky-100">Main warehouse → Outlet</p>
          <strong className="block text-2xl tracking-tight">{destination.name}</strong>
          {destination.address && <p className="text-sm text-sky-100">{destination.address}</p>}
        </div> : <>
          <p className="mt-5 text-xs font-medium text-sky-100">Amount due</p>
          <strong aria-live="polite" className="block text-3xl tracking-tight [overflow-wrap:anywhere]">{invalidDiscount?"—":money(total/100)}</strong>
        </>}
      </header>
      <fieldset disabled={busy} className="min-w-0 p-4 sm:p-5">
        {!cart.length && <div className="grid justify-items-center gap-2 py-8 text-center">
          <span className="rounded-full bg-accent p-4 text-primary"><BasketIcon className="size-7"/></span>
          <strong>{destination?"No products selected":"Your bill is empty"}</strong>
          <p className="text-sm text-subtle">Select a product to add it here.</p>
        </div>}
        <div className="max-h-[35dvh] divide-y divide-border overflow-y-auto">
          {cart.map(l=>{
            const product = products.get(l.id);
            const balance = product?.balance ?? 0;
            const remaining = Number((balance-l.qty).toFixed(3));
            const min = allowsFraction(l.unit) ? 0.001 : 1;
            return <div key={l.id} className="grid gap-2 py-3 first:pt-0">
              <div className="flex justify-between gap-3 text-sm font-bold">
                <span className="[overflow-wrap:anywhere]">{l.name}</span><span className="shrink-0">{money(lineTotal(l))}</span>
              </div>
              {destination && <div className="flex flex-wrap justify-between gap-1 rounded-lg bg-canvas px-2 py-1.5 text-xs">
                <span className="text-subtle">Available · {balance} {l.unit}</span>
                {remaining<0 ? <b className="text-destructive">Exceeds stock</b> :
                  <b className={remaining<=(product?.reorder??0)?"text-amber-700 dark:text-amber-300":""}>After sending · {remaining} {l.unit}</b>}
              </div>}
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-xs text-subtle">{money(l.price)} / {l.unit}</span>
                <div className="flex items-center rounded-lg border border-border">
                  <Button size="icon-sm" variant="ghost" aria-label={"Decrease "+l.name} disabled={l.qty<=min}
                    onClick={()=>changeQty(l.id,Math.max(min,Number((l.qty-1).toFixed(3))))}><Minus/></Button>
                  <Input type="number" required aria-label={l.name+" quantity"} min={min} max={balance} step={min}
                    className="h-9 w-17 appearance-none border-0 px-1 text-center shadow-none [&::-webkit-inner-spin-button]:appearance-none"
                    value={l.qty || ""} onChange={e=>changeQty(l.id,Number(e.target.value))}/>
                  <Button size="icon-sm" variant="ghost" aria-label={"Increase "+l.name} disabled={l.qty>=balance}
                    onClick={()=>changeQty(l.id,Math.min(balance,Number((l.qty+1).toFixed(3))))}><Plus/></Button>
                </div>
                <Button size="icon-sm" variant="ghost" aria-label={"Remove "+l.name} className="text-destructive"
                  onClick={()=>{setCart(cart.filter(c=>c.id!==l.id)); if(cart.length===1) setDiscount("");}}><Trash2/></Button>
              </div>
            </div>;
          })}
        </div>
        {cart.length>=100 && <p className="text-sm">Maximum 100 products per {destination?"dispatch":"bill"}.</p>}
        {destination ? <div className="grid gap-3 border-t border-dashed border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-1 text-sm">
            <span>Value at selling price</span><strong aria-live="polite" className="text-lg">{money(subtotal)}</strong>
          </div>
          <p className="text-xs leading-relaxed text-subtle">Sending deducts these quantities from main stock immediately. The outlet adds them to stock when it confirms receipt.</p>
          <Button size="lg" type="submit" className="h-auto min-h-12 whitespace-normal [overflow-wrap:anywhere]" disabled={busy || !cart.length}>
            <Send/>{busy?"Sending…":"Send to "+destination.name}
          </Button>
        </div> : <div className="grid gap-3 border-t border-dashed border-border pt-4 text-sm">
          <div className="flex justify-between"><span>Subtotal</span><strong>{money(subtotal)}</strong></div>
          <label className="flex flex-wrap items-center justify-between gap-2">
            <span>Bill discount (Rs)<span className="block text-xs text-subtle">Maximum {money(maxDiscount)}</span></span>
            <Input className="w-28 text-right" type="number" min="0" max={maxDiscount.toFixed(2)} step="0.01"
              disabled={!cart.length} placeholder="0.00" value={discount} onChange={e=>setDiscount(e.target.value)}/>
          </label>
          {invalidDiscount && <p role="alert" className="text-destructive">Enter a discount between Rs 0 and {money(maxDiscount)}.</p>}
          <Button size="lg" type="submit" className="mt-1 h-auto min-h-12 whitespace-normal" disabled={busy || !cart.length || invalidDiscount || total<=0}>
            <Banknote/>{busy?"Creating bill…":"Confirm cash & create bill"}
          </Button>
        </div>}
      </fieldset>
    </form>
  </div>;
}
