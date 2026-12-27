import { parseMoney } from "./products";
import { round2 } from "./pos-pricing";

export function monthlyPricing(priceText: string, months: number) {
  const price = parseMoney(priceText);
  const total = peopleValue(price, months);
  const valid = Number.isInteger(months) && months >= 1 && months <= 1200 &&
    price > 0 && Number.isFinite(total) && total < 1e12;
  return { price, total, valid };
}

// Deliveries and returns need line values. Split the agreed total equally
// across distinct products, assigning any remaining cents once.
export function packageAmounts<T extends { quantity: number }>(lines: T[], total: number) {
  const cents = Math.round(total * 100);
  const share = Math.floor(cents / lines.length);
  const remainder = cents % lines.length;
  return lines.map((line, index) => {
    const lineTotal = (share + (index < remainder ? 1 : 0)) / 100;
    return { ...line, lineTotal, unitPrice: round2(lineTotal / line.quantity), discount: 0 };
  });
}

export function peopleValue(value:number, people:number) {
  return Math.round(value*100)*people/100;
}

// Only the amounts change. Physical quantities are shared by the whole group.
export function groupPrice<T extends {unitPrice:number;discount:number;lineTotal:number}>(line:T,people:number) {
  return {...line,unitPrice:peopleValue(line.unitPrice,people),discount:peopleValue(line.discount,people),
    lineTotal:peopleValue(line.lineTotal,people)};
}

export function orderBalance(total:number,returned:number,paid:number) {
  return Math.max(0,Math.round((total-returned-paid)*100)/100);
}
