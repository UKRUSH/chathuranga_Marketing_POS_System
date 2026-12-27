"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { authorizeAction } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { convertFirst, firstPackageOptions, releaseReward } from "@/lib/sample-rewards";
import { MIN_INSTALLMENTS, MAX_INSTALLMENTS } from "@/lib/installment-labels";
import { getDb } from "@/lib/db";
import { audit } from "@/lib/audit";
import { invalidate } from "@/lib/cache";
import { StockError } from "@/lib/inventory";
import { PaymentError } from "@/lib/payments";
import { deleteSample, sampleCustomers, sampleOrders, assignSampleOrder, issueSample, resolveSample } from "@/lib/samples";

export async function findCustomers(q:string) {
  const auth = await authorizeAction("samples.manage");
  if (!auth.ok || typeof q!=="string" || q.trim().length<2) return [];
  return sampleCustomers(q.trim().slice(0,80));
}

export async function documents(id:string) {
  const auth = await authorizeAction("samples.manage");
  if (!auth.ok || !z.string().uuid().safeParse(id).success) return [];
  return sampleOrders({customerId:id});
}

const uuid = z.string().uuid();
export async function conversionDetails(id:string) {
  const auth = await authorizeAction("samples.manage");
  if (!auth.ok || !can(auth.user.role,"orders.create") || !can(auth.user.role,"payments.manage") || !uuid.safeParse(id).success)
    return {error:"Order creation and payment management access required."};
  try { return await firstPackageOptions(id); }
  catch(error) {
    if (error instanceof StockError) return {error:error.message};
    throw error;
  }
}

const input = z.discriminatedUnion("action",[
  z.object({action:z.literal("issue"),id:uuid,customerId:uuid,packageId:uuid,version:z.string().max(20),orderId:uuid.optional()}),
  z.object({action:z.literal("assign"),id:uuid,orderId:uuid}),
  z.object({action:z.literal("link"),id:uuid,choice:uuid}),
  z.object({action:z.literal("first"),id:uuid,routeId:uuid,total:z.number().positive(),firstDue:z.string().date(),
    count:z.number().int().min(MIN_INSTALLMENTS).max(MAX_INSTALLMENTS),frequency:z.enum(["weekly","biweekly","monthly"])}),
  z.object({action:z.literal("reward"),id:uuid}),
  z.object({action:z.literal("delete"),id:uuid,status:z.enum(["issued","returned","free"])}),
  z.object({action:z.literal("returned"),id:uuid}),
  z.object({action:z.literal("free"),id:uuid}),
]);

export async function submitSample(value:z.infer<typeof input>) {
  const auth = await authorizeAction("samples.manage");
  if (!auth.ok) return {error:auth.error};
  const parsed = input.safeParse(value);
  if (!parsed.success) return {error:"Check the customer, package and selected document."};
  const data = parsed.data;
  if (data.action==="first" && (!can(auth.user.role,"orders.create") || !can(auth.user.role,"payments.manage")))
    return {error:"Order creation and payment management access required."};
  const db = await getDb();
  try {
    const saved = await db.transaction(async tx=>{
      const row = data.action==="assign" ? await assignSampleOrder(tx,data.id,data.orderId) :
        data.action==="issue" ? await issueSample(tx,data,auth.user) :
        data.action==="delete" ? await deleteSample(tx,data.id,data.status) :
        data.action==="first" ? await convertFirst(tx,data.id,data,auth.user) :
        data.action==="reward" ? await releaseReward(tx,data.id,auth.user) :
        await resolveSample(tx,data.id,data.action,auth.user,"choice" in data?data.choice:undefined);
      await audit({actor:auth.user,action:"sample."+data.action,entityType:"sample",entityId:row.id,
        summary:"SMP-"+row.number+" / "+data.action,metadata:{routeId:data.action==="first"?data.routeId:undefined,customerId:row.customerId,planId:row.planId,orderId:row.orderId,saleId:row.saleId}},tx);
      return {number:row.number,customerId:row.customerId,orderId:row.orderId};
    });
    if (data.action==="issue" || data.action==="returned" || data.action==="reward") {
      invalidate("stock","catalog","orders","notifications");
      revalidatePath("/inventory","layout");
    }
    if (saved.orderId) {
      revalidatePath("/orders");
      revalidatePath("/orders/"+saved.orderId);
    }
    revalidatePath("/samples");
    revalidatePath("/customers","layout");
    if (data.action==="first" || data.action==="reward") {
      invalidate("customers","orders","deliveries","money");
      for (const path of ["/orders","/payments","/deliveries"]) revalidatePath(path,"layout");
      revalidatePath("/dashboard");
    }
    return saved;
  } catch(error) {
    if (error instanceof StockError || error instanceof PaymentError) return {error:error.message};
    throw error;
  }
}
