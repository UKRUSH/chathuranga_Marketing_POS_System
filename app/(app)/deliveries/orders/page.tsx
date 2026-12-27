import { redirect } from "next/navigation";

/** Moved: the orders list lives on Orders and samples. */
export default function Page() {
  redirect("/orders");
}
