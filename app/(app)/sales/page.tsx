import { redirect } from "next/navigation";

/** The sales list was removed: invoices stay reachable from customers, payments and refunds. */
export default function SalesPage() {
  redirect("/dashboard");
}
