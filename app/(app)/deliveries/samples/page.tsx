import { redirect } from "next/navigation";

/** Moved: the samples list lives on Orders and samples → Sample deliveries. */
export default function Page() {
  redirect("/orders/samples");
}
