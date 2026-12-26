import { redirect } from "next/navigation";

/** Teams are now each vehicle's crew (set on the vehicle's page): the old list goes to Vehicles. */
export default function TeamsPage() {
  redirect("/vehicles");
}
