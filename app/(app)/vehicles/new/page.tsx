import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { createVehicle } from "../actions";
import { VehicleForm } from "../vehicle-form";

export const metadata: Metadata = { title: "New vehicle" };

export default function NewVehiclePage() {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/vehicles" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Vehicles
      </Link>
      <PageHeader title="New vehicle" description="Add a lorry, van or bike used for deliveries. Then add its crew and the routes it runs on its page." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewVehicle />
      </Suspense>
    </div>
  );
}

async function NewVehicle() {
  const { allowed } = await authorize("delivery.manage");
  if (!allowed) return <AccessDenied />;
  return <VehicleForm action={createVehicle} submitLabel="Save vehicle" cancelHref="/vehicles" />;
}
