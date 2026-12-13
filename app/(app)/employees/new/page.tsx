import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { todayIso } from "@/lib/format";
import { createEmployee } from "../actions";
import { EmployeeForm } from "../employee-form";

export const metadata: Metadata = { title: "New employee" };

export default function NewEmployeePage() {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/employees" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Employees
      </Link>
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
