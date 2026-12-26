import { redirect } from "next/navigation";

/** A crew is created with its vehicle. */
export default function NewTeamPage() {
  redirect("/vehicles/new");
}
