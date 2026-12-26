import { redirect } from "next/navigation";

/**
 * The field POS is gone: crews no longer sell freely from the vehicle — they deliver ordered goods
 * and print a delivery bill (Total / Paid / Remaining) for the customer. Old POS invoices stay
 * under Sales.
 */
export default function PosPage() {
  redirect("/deliveries/today");
}
