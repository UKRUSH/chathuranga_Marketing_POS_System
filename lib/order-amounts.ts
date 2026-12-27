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
