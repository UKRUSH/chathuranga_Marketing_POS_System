export function scheduleDate(start:string,index:number) {
  const [y,m,d]=start.split("-").map(Number);
  const day=Math.min(d,new Date(Date.UTC(y,m+index,0)).getUTCDate());
  return new Date(Date.UTC(y,m-1+index,day)).toISOString().slice(0,10);
}

export function scheduleDates(order:{planStart:string|null;deliveryDate:string;peopleCount:number}, skipped=0) {
  return Array.from({length:Math.min(order.peopleCount,1200)+skipped},(_,i)=>scheduleDate(order.planStart??order.deliveryDate,i));
}

export function subOrderNumber(parent:string,sequence:number) {
  return parent+"-"+String(sequence).padStart(2,"0");
}
