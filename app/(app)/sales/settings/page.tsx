import { Suspense } from "react";
import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { getPosSettings } from "@/lib/settings";
import { LimitForm } from "./limit-form";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Discount limit" };

export default function SalesSettingsPage() {
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <BackLink href="/dashboard" />
      <PageHeader title="POS discount limit" description="Prices can never go below a product's lowest allowed price. Within that, this sets how much a sales rep may give away alone." />
      <Suspense fallback={<CardSkeleton />}>
        <Settings />
      </Suspense>
    </div>
  );
}

async function Settings() {
  const { allowed } = await authorize("users.manage");
  if (!allowed) return <AccessDenied />;
  const settings = await getPosSettings();
  return (
    <Card className="animate-in">
      <CardContent>
        <LimitForm current={settings.repDiscountLimitPercent} />
      </CardContent>
    </Card>
  );
}
