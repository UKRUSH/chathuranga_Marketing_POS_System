import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { getEmployee } from "@/lib/data/employees";
import { todayIso } from "@/lib/format";
import { updateEmployee } from "../../actions";
import { EmployeeForm } from "../../employee-form";

export const metadata: Metadata = { title: "Edit employee" };

export default function EditEmployeePage({ params }: PageProps<"/employees/[id]/edit">) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Suspense fallback={<Skeleton className="h-8 w-40 rounded-full" />}>
        <BackLink params={params} />
      </Suspense>
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <EditEmployee params={params} />
      </Suspense>
    </div>
  );
}

async function BackLink({ params }: Pick<PageProps<"/employees/[id]/edit">, "params">) {
  const { id } = await params;
  return (
    <Link href={`/employees/${id}`} className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
      <ArrowLeft /> Back to employee
    </Link>
  );
}

async function EditEmployee({ params }: Pick<PageProps<"/employees/[id]/edit">, "params">) {
  const { allowed } = await authorize("employees.manage");
  if (!allowed) return <AccessDenied />;

  const { id } = await params;
  const data = await getEmployee(id);
  if (!data) notFound();
  const { employee } = data;

  return (
    <>
      <PageHeader title={`Edit ${employee.fullName}`} description={`Employee code ${employee.code}`} />
      <EmployeeForm
        action={updateEmployee.bind(null, employee.id)}
        submitLabel="Save changes"
        cancelHref={`/employees/${employee.id}`}
        maxDate={todayIso()}
        defaults={{
          fullName: employee.fullName,
          nic: employee.nic ?? "",
          phone: employee.phone,
          email: employee.email ?? "",
          address: employee.address ?? "",
          designation: employee.designation,
          joinedOn: employee.joinedOn ?? "",
          notes: employee.notes ?? "",
        }}
      />
    </>
  );
}
