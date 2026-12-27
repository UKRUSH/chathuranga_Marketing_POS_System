import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { Database } from "../lib/db";
import * as s from "../lib/db/schema";
import { eq } from "drizzle-orm";

import { scheduleDate } from "../lib/order-month";

async function main(){
  const client=new PGlite();
  try {
    const local=drizzle(client,{schema:s});
    await migrate(local,{migrationsFolder:"drizzle"});
    const db=local as unknown as Database;
    Object.assign(globalThis,{__cmsDb:Promise.resolve(db)});
    // Supply request metadata and cache hooks for this standalone test process.
    const cache=require.cache;
    function stub(name:string,exports:object){
      const key=require.resolve(name);
      cache[key]={...cache[key],exports} as NodeModule;
    }
    stub("next/headers",{headers:async()=>new Headers()});
    stub("next/cache",{revalidatePath:()=>{},updateTag:()=>{},revalidateTag:()=>{}});
    const {recordMonthlyCall,replaceShipment}=await import("../lib/monthly-orders");
    const [employee]=await db.insert(s.employees).values({fullName:"Tester",code:"1",phone:"123",designation:"Office"}).returning();
    const [user]=await db.insert(s.users).values({employeeId:employee.id,username:"tester",passwordHash:"test",role:"office"}).returning();
    const [customer]=await db.insert(s.customers).values({name:"Buyer",code:"1",phone:"0770000000"}).returning();
    const [category]=await db.insert(s.categories).values({name:"Test"}).returning();
    const [product]=await db.insert(s.products).values({sku:"A",name:"A",sellingPrice:20,categoryId:category.id}).returning();
    await db.insert(s.warehouseStock).values({productId:product.id,onHand:10,reserved:1});
    const [root]=await db.insert(s.orders).values({customerId:customer.id,number:"TEST",peopleCount:10,deliveryDate:"2099-12-31",
      deliveryAddress:"Test",contactPhone:customer.phone,status:"confirmed",subtotal:200,total:200}).returning();
    await db.insert(s.orderItems).values({orderId:root.id,productId:product.id,sku:"A",productName:"A",unit:product.unit,
      quantity:1,reservedQuantity:1,unitPrice:200,lineTotal:200});
    const [vehicle]=await db.insert(s.vehicles).values({registrationNo:"TEST-01",type:"van"}).returning();
    const [route]=await db.insert(s.routes).values({name:"Test route",code:"RT-001"}).returning();
    await db.insert(s.teams).values({name:"Test team",vehicleId:vehicle.id});
    await db.update(s.customers).set({routeId:route.id});
    const actor={id:user.id,fullName:"Tester",role:"office" as const,sessionId:"test",username:"tester",mustChangePassword:false,
      employeeId:employee.id,outletOnly:false,outletId:null,employeeCode:"1",designation:"Office"};
    const call=(date:string,decision:"included"|"skip",id=root.id)=>db.transaction(tx=>recordMonthlyCall(tx,id,date,decision,actor));
    assert.equal(scheduleDate(root.deliveryDate,2),"2100-02-28");
    assert.equal(scheduleDate(root.deliveryDate,3),"2100-03-31");
    await assert.rejects(call(root.deliveryDate,"included"),/active crew/);
    for(const visitDate of [root.deliveryDate])
      await db.insert(s.routeVisits).values({routeId:route.id,vehicleId:vehicle.id,visitDate});
    await db.update(s.customers).set({routeId:null});
    await db.transaction(tx=>recordMonthlyCall(tx,root.id,root.deliveryDate,"included",actor,route.id));
    const {routeOrders}=await import("../lib/data/orders");
    const {monthlyEvents}=await import("../lib/data/monthly-calendar");
    assert.equal((await routeOrders(route,actor)).orders.length,1);
    assert.equal((await monthlyEvents("2100-02"))[0].date,"2100-02-28");
    assert.equal((await monthlyEvents("2100-10")).length,0);
    await db.update(s.customers).set({routeId:route.id});
    await assert.rejects(db.transaction(tx=>recordMonthlyCall(tx,root.id,"2100-01-31","included",actor,customer.id)),/original route/);
    const {createPackage,orderPackageOptions}=await import("../lib/inventory-packages");
    await db.transaction(tx=>createPackage(tx,"Double",[{productId:product.id,quantity:2,unit:product.unit,name:product.name}],user.id));
    const [choice]=await orderPackageOptions();
    const [other]=await db.insert(s.routes).values({name:"Other",code:"RT-002"}).returning();
    await db.insert(s.routeVisits).values({routeId:other.id,vehicleId:vehicle.id,visitDate:"2100-01-31"});
    await assert.rejects(call("2100-01-31","included"),/already booked/);
    await db.delete(s.routeVisits).where(eq(s.routeVisits.routeId,other.id));
    const included=await db.transaction(tx=>recordMonthlyCall(tx,root.id,"2100-01-31","included",actor,route.id,choice));
    assert.ok(included);
    const [automatic]=await db.select().from(s.routeVisits).where(eq(s.routeVisits.visitDate,"2100-01-31"));
    assert.equal(automatic.vehicleId,vehicle.id);
    assert.equal(automatic.routeId,route.id);
    assert.equal(included.child.number,"TEST-01");
    assert.equal(included.child.shipmentPackage,"Double");
    assert.equal((await db.select().from(s.warehouseStock))[0].reserved,3);
    const replace=(pack?:typeof choice)=>db.transaction(tx=>replaceShipment(tx,root.id,included.child.id,actor,pack));
    await replace();
    assert.equal((await db.select().from(s.warehouseStock))[0].reserved,2);
    await db.update(s.warehouseStock).set({onHand:2});
    await assert.rejects(replace(choice),/stock/);
    assert.equal((await db.select().from(s.warehouseStock))[0].reserved,2);
    assert.equal((await db.select().from(s.orderItems).where(eq(s.orderItems.orderId,included.child.id)))[0].quantity,1);
    await db.update(s.warehouseStock).set({onHand:10});
    assert.equal(included?.child.total,0);
    await assert.rejects(call("2100-01-31","included"),/already/);
    await assert.rejects(call("2100-02-28","included",included.child.id),/original/);
    assert.equal(await call("2100-02-28","skip"),null);
    await assert.rejects(call("2101-01-31","included"),/scheduled month/);
    await db.update(s.warehouseStock).set({onHand:2});
    await assert.rejects(call("2100-03-31","included"),/stock/);
    assert.equal((await db.select().from(s.routeVisits)).length,2);
    await db.insert(s.routeVisits).values({routeId:route.id,visitDate:"2100-03-31"});
    await db.update(s.warehouseStock).set({onHand:10});
    const billed=await call("2100-03-31","included");
    assert.equal(billed?.child.total,0);
    assert.equal(billed.child.number,"TEST-02");
    assert.equal((await monthlyEvents("2100-10"))[0].date,"2100-10-31");
    assert.equal((await monthlyEvents("2100-11")).length,0);
    const {listOrders}=await import("../lib/data/orders");
    const {getCustomer}=await import("../lib/data/customers");
    const history=await listOrders({customerId:customer.id,mainOnly:true,page:1},actor);
    assert.equal(history.total,1);
    assert.deepEqual(history.rows.map(row=>row.id),[root.id]);
    assert.equal((await getCustomer(customer.id))?.stats.orders,1);
    assert.equal((await db.select().from(s.routeVisits).where(eq(s.routeVisits.visitDate,"2100-03-31")))[0].vehicleId,vehicle.id);
    assert.equal((await db.select().from(s.deliveries)).length,3);
    assert.equal((await db.select().from(s.orderItems).where(eq(s.orderItems.orderId,billed.child.id)))[0].quantity,1);
    const [stock]=await db.select().from(s.warehouseStock);
    assert.equal(stock.reserved,3);
    assert.equal(stock.onHand,10);
    assert.equal((await db.select().from(s.orders)).length,3);
    assert.equal((await db.select().from(s.monthlyOrders)).length,3);
    stub("../lib/auth/dal",{authorizeAction:async()=>({ok:true,user:actor})});
    const {completeDelivery}=await import("../app/(app)/deliveries/actions");
    const {getDeliveryBill}=await import("../lib/data/delivery-bill");
    const {planMonths,deliveryInstallment}=await import("../lib/data/plan-months");
    stub("next/navigation",{redirect:()=>{throw new Error("NEXT_REDIRECT");}});
    const {recordMonthPayment}=await import("../app/(app)/payments/actions");
    // A cash-only customer owes one installment on the first delivery, not the entire plan.
    await db.update(s.customers).set({creditLimit:0});
    for(const [index,order] of [root,included.child,billed.child].entries()){
      const [delivery]=await db.select().from(s.deliveries).where(eq(s.deliveries.orderId,order.id));
      const [item]=await db.select().from(s.deliveryItems).where(eq(s.deliveryItems.deliveryId,delivery.id));
      if (index === 1) {
        const current = await recordMonthPayment(root.id, "2100-01", {method:"cash", amount:"5"});
        assert.equal(current.status, "success", current.message);
        const future = await recordMonthPayment(root.id, "2100-03", {method:"cash", amount:"20"});
        assert.equal(future.status, "success", future.message);
      }
      const updated = await planMonths(root.id);
      assert.ok(updated);
      const installment = deliveryInstallment(updated, delivery.id, delivery.deliveryDate);
      assert.ok(installment);
      assert.equal(installment.due, [20, 15, 0][index]);
      assert.equal(installment.remaining, [200, 155, 140][index]);
      const result=await completeDelivery(delivery.id,{lines:[{itemId:item.id,delivered:"1"}],receiverName:"Buyer",note:"",
        payment:{method:"cash",amount:index === 0 ? "" : String(installment.due),installmentDue:installment.due}});
      assert.equal(result.status,"success",result.message);
      const bill=await getDeliveryBill(delivery.id,actor);
      assert.ok(bill?.ready);
      assert.equal(bill.total,200);
      assert.equal(bill.packagePrice,20);
      assert.equal(bill.months,10);
      assert.ok(bill.lines.every(line => !("unitPrice" in line) && !("amount" in line)));
      assert.equal(bill.paid,installment.due);
      assert.equal(bill.remaining,installment.remaining - installment.due);
    }
    assert.equal((await db.select().from(s.warehouseStock))[0].onHand,7);
    const report=await routeOrders(route,actor);
    assert.deepEqual(report.orders.map(r=>[r.monthIndex,r.months,r.total,r.remaining]),
      [[3,10,200,140],[2,10,200,140],[1,10,200,140]]);
    await assert.rejects(replace(choice),/unloaded/);
    const allocations=await db.select().from(s.paymentAllocations);
    assert.equal(allocations.length,4);
    assert.ok(allocations.every(a=>a.orderId===root.id));
    // Months and their payments, and a payment added for one month.
    let months=await planMonths(root.id);
    assert.ok(months);
    assert.deepEqual(months.rows.slice(0,4).map(r=>[r.month,r.kind,r.expected,r.paid]),
      [["2099-12","delivery",20,20],["2100-01","delivery",20,20],["2100-02","skipped",0,0],["2100-03","delivery",20,20]]);
    assert.equal(months.remaining,140);
    const first = months.rows[0];
    assert.equal(deliveryInstallment(months, first.trip!.id, first.date)?.due, 0);
    const example = { ...months, total: 80000, remaining: 80000, rows: [{ ...first, expected: 8000, paid: 0 }] };
    const due = deliveryInstallment(example, first.trip!.id, first.date)!;
    assert.equal(due.due, 8000);
    assert.equal(due.remaining - due.due, 72000);
    const prepaid = { ...example, remaining: 77000, rows: [{ ...example.rows[0], paid: 2000, pending: 1000 }] };
    assert.equal(deliveryInstallment(prepaid, first.trip!.id, first.date)?.due, 5000);
    assert.equal((await recordMonthPayment(root.id,"2100-02",{method:"cash",amount:"20"})).status,"error");
    assert.match((await recordMonthPayment(root.id,"2100-04",{method:"cash",amount:"500"})).message??"",/left to pay/);
    const paidMonth=await recordMonthPayment(root.id,"2100-04",{method:"cash",amount:"20"});
    assert.equal(paidMonth.status,"success",paidMonth.message);
    months=await planMonths(root.id);
    assert.equal(months?.rows.find(r=>r.month==="2100-04")?.paid,20);
    assert.equal(months?.remaining,120);
    assert.equal((await db.select().from(s.payments).where(eq(s.payments.planMonth,"2100-04-01"))).length,1);
    await call("2100-10-31","skip");
    await assert.rejects(call("2100-10-31","skip"),/already/);
    assert.equal((await monthlyEvents("2100-11"))[0].date,"2100-11-30");
    const extra=await call("2100-11-30","included");
    assert.equal(extra?.child.number,"TEST-03");
    assert.equal((await routeOrders(route,actor)).orders[0].monthIndex,10);
    assert.equal((await monthlyEvents("2100-12")).length,0);
    // A sample the customer holds can stand in for a month: no delivery, no replacement month.
    const {usableSamples}=await import("../lib/monthly-orders");
    const sampleRow=(id:string,customerId=customer.id)=>({id,customerId,customer:{id:customerId,code:"1",name:"Buyer",shop:null,phone:"0770000000",
      phone2:null,nic:null,address:null,area:null,route:null,routeCode:null,stop:null,type:"retail"},packageName:"PKG-1 / Trial",
      lines:[{productId:product.id,quantity:1,unit:product.unit,name:"A"}],issuedBy:user.id,issuer:"Tester"});
    const [stranger]=await db.insert(s.customers).values({name:"Other",code:"2",phone:"0770000001"}).returning();
    const [foreign]=await db.insert(s.samples).values(sampleRow(crypto.randomUUID(),stranger.id)).returning();
    const [held]=await db.insert(s.samples).values(sampleRow(crypto.randomUUID())).returning();
    assert.deepEqual(await usableSamples(root.id,customer.id),[]);
    const sampleCall=(date:string,sampleId?:string)=>db.transaction(tx=>recordMonthlyCall(tx,root.id,date,"sample",actor,undefined,undefined,undefined,sampleId));
    await assert.rejects(sampleCall("2100-04-30"),/Choose the sample/);
    await assert.rejects(sampleCall("2100-04-30",foreign.id),/issued to this customer/);
    await assert.rejects(sampleCall(root.deliveryDate,held.id),/already been recorded|first/);
    await assert.rejects(sampleCall("2100-04-30",held.id),/Link this sample/);
    const {assignSampleOrder}=await import("../lib/samples");
    await db.transaction(tx=>assignSampleOrder(tx,held.id,root.id));
    assert.deepEqual(await usableSamples(crypto.randomUUID(),customer.id),[]);
    assert.deepEqual((await usableSamples(root.id,customer.id)).map(r=>r.id),[held.id]);
    const before=await db.select().from(s.deliveries);
    assert.equal(await sampleCall("2100-04-30",held.id),null);
    const [usedRow]=await db.select().from(s.samples).where(eq(s.samples.id,held.id));
    assert.equal(usedRow.status,"used");
    assert.equal(usedRow.orderId,root.id);
    const [sampleMonth]=await db.select().from(s.monthlyOrders).where(eq(s.monthlyOrders.sampleId,held.id));
    assert.equal(sampleMonth.month,"2100-04-01");
    assert.equal(sampleMonth.childId,null);
    assert.equal((await db.select().from(s.deliveries)).length,before.length);
    assert.equal((await db.select().from(s.warehouseStock))[0].onHand,7);
    assert.equal((await monthlyEvents("2100-12")).length,0);
    assert.equal((await monthlyEvents("2100-04"))[0].status,"Sample used");
    await assert.rejects(sampleCall("2100-05-31",held.id),/no longer with the customer/);
    await assert.rejects(call("2100-04-30","included"),/already/);
    assert.equal((await usableSamples(root.id,customer.id)).length,0);
    const {listSamples}=await import("../lib/samples");
    const listed=await listSamples({id:held.id});
    assert.equal(listed[0].usedMonth,"2100-04-01");
    const {sampleStatusCounts}=await import("../lib/samples");
    assert.deepEqual(await sampleStatusCounts({}),{issued:1,used:1});
    assert.deepEqual(await sampleStatusCounts({q:"SMP-"+foreign.number}),{issued:1});
    const next=await call("2100-05-31","included");
    assert.equal(next?.child.number,"TEST-04");
    const {routeOptions}=await import("../lib/data/routes");
    stub("next/navigation",{redirect:()=>{throw new Error("NEXT_REDIRECT");}});
    const {quickCreateCustomer}=await import("../app/(app)/customers/actions");
    const caller={name:"Test caller",phone:"0771112233",nic:"901234567v"};
    const added=await quickCreateCustomer(caller);
    assert.ok(added.ok);
    const [saved]=await db.select().from(s.customers).where(eq(s.customers.id,added.customer.id));
    assert.equal(saved.nic,"901234567V");
    assert.equal(saved.type,"retail");
    assert.equal(saved.businessName,null);
    const duplicate=await quickCreateCustomer({...caller,phone:"0771112234"});
    assert.ok(!duplicate.ok && duplicate.fieldErrors?.nic);
    const {saveOrder}=await import("../app/(app)/orders/actions");
    const option=(await routeOptions("2099-01-01")).find(r=>r.id===route.id);
    assert.equal(option?.nextVisit,root.deliveryDate);
    const form=new FormData();
    for(const [key,value] of Object.entries({customerId:customer.id,routeId:route.id,contactPhone:customer.phone,
      deliveryAddress:"Test delivery address",months:"3",monthlyPrice:"15.25",deliveryDate:"2100-01-31",
      lines:JSON.stringify([{productId:product.id,quantity:"1"}])})) form.set(key,value);
    const stale=await saveOrder(null,{status:"idle"},form);
    assert.match(stale.message??"",/next route visit changed/);
    form.set("deliveryDate",root.deliveryDate);
    await assert.rejects(saveOrder(null,{status:"idle"},form),/NEXT_REDIRECT/);
    const [draft]=await db.select().from(s.orders).where(eq(s.orders.status,"draft"));
    assert.equal(draft.total,45.75);
    assert.equal(draft.planRouteId,route.id);
    assert.equal(draft.planStart,root.deliveryDate);
    assert.equal(draft.deliveryDate,root.deliveryDate);
    console.log("Monthly billing, skip, sample months, month boundaries, duplicate protection and reservations passed.");
  } finally {await client.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
