import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { getPosSettings } from "@/lib/settings";
import { LimitForm } from "./limit-form";

export const metadata: Metadata = { title: "Discount limit" };

export default function SalesSettingsPage() {
  return (
    <div className="mx-auto grid w-full max-w-2xl gap-6">
      <Link href="/sales" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Sales
      </Link>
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
