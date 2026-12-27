import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { getVehicle } from "@/lib/data/delivery";
import { updateVehicle } from "../../actions";
import { VehicleForm } from "../../vehicle-form";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "Edit vehicle" };

type Props = PageProps<"/vehicles/[id]/edit">;

export default function EditVehiclePage({ params }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <BackLink href="/vehicles" />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <EditVehicle params={params} />
      </Suspense>
    </div>
  );
}

async function EditVehicle({ params }: Pick<Props, "params">) {
  const { allowed } = await authorize("delivery.manage");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const data = await getVehicle(id);
  if (!data) notFound();
  const v = data.vehicle;
  return (
    <>
      <PageHeader title={`Edit ${v.registrationNo}`} />
      <VehicleForm
        action={updateVehicle.bind(null, v.id)}
        submitLabel="Save changes"
        cancelHref={`/vehicles/${v.id}`}
        defaults={{
          registrationNo: v.registrationNo,
          type: v.type,
          makeModel: v.makeModel ?? "",
          capacityKg: v.capacityKg == null ? "" : String(v.capacityKg),
          insuranceExpiry: v.insuranceExpiry ?? "",
          licenceExpiry: v.licenceExpiry ?? "",
          notes: v.notes ?? "",
        }}
      />
    </>
  );
}
