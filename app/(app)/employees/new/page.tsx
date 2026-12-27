import { Suspense } from "react";
import type { Metadata } from "next";
import { AccessDenied } from "@/components/access-denied";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { todayIso } from "@/lib/format";
import { createEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";
import { BackLink } from "@/components/back-link";

export const metadata: Metadata = { title: "New employee" };

export default function NewEmployeePage() {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <BackLink href="/employees" />
      <PageHeader
        title="New employee"
        description="An employee code is assigned automatically. You can create a system login after saving."
      />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewEmployeeForm />
      </Suspense>
    </div>
  );
}

async function NewEmployeeForm() {
  const { allowed } = await authorize("employees.manage");
  if (!allowed) return <AccessDenied />;
  return <EmployeeForm action={createEmployee} submitLabel="Save employee" cancelHref="/employees" maxDate={todayIso()} />;
}
