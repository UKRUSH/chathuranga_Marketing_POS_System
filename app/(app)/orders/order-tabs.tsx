import { Suspense } from "react";
import { SectionTabs, SectionTabsFallback, type SectionTab } from "@/components/section-tabs";
import { requireUser } from "@/lib/auth/dal";
import { can } from "@/lib/auth/permissions";
import { isTeamScoped } from "@/lib/data/delivery";

/** Orders and the sample deliveries, side by side. Only shown on these two list pages. */
export function OrderTabs({ samples }: { samples: boolean }) {
  const tabs: SectionTab[] = [
    { href: "/orders", label: "Orders" },
    ...(samples ? [{ href: "/orders/samples", label: "Sample deliveries" }] : []),
  ];
  if (tabs.length < 2) return null;
  return (
    <Suspense fallback={<SectionTabsFallback tabs={tabs} label="Orders and samples" />}>
      <SectionTabs tabs={tabs} label="Orders and samples" />
    </Suspense>
  );
}

/** The tabs for the signed-in user (the samples tab needs sample access). */
export async function OrderTabsFor() {
  const user = await requireUser();
  // A crew sees its own vehicle's samples there too.
  return <OrderTabs samples={can(user.role, "samples.manage") || isTeamScoped(user)} />;
}
