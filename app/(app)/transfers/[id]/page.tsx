import { redirect } from "next/navigation";

/**
 * Vehicle loadings, end-of-day returns and discrepancy checks are no longer used: crews deliver
 * ordered goods straight from the warehouse (migration 0021 closed what was still open).
 */
export default function RetiredVehicleStockPage() {
  redirect("/vehicles");
}
