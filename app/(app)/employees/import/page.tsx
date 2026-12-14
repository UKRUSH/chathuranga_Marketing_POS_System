import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { SpreadsheetImport } from "@/components/spreadsheet-import";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { EMPLOYEE_IMPORT_COLUMNS } from "@/lib/csv";
import { commitEmployeeImport, previewEmployeeImport } from "./actions";

export const metadata: Metadata = { title: "Import employees" };

export default function ImportEmployeesPage() {
  return (
    <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-6">
      <Link href="/employees" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Employees
      </Link>
      <PageHeader
        title="Import employees"
        description="Add your staff list from a spreadsheet. Employee codes are given automatically. System logins are then created one by one from each employee's page."
      />
      <Suspense fallback={<CardSkeleton className="min-h-80" />}>
        <Guard />
      </Suspense>
    </div>
  );
}

async function Guard() {
  const { allowed } = await authorize("employees.manage");
  if (!allowed) return <AccessDenied />;
  return (
    <SpreadsheetImport
      noun="employee"
      columns={EMPLOYEE_IMPORT_COLUMNS}
      example={[
        ["Kamal Jayasinghe", "Team Leader", "0771234567", "199012345678", "", "8 Lake Rd, Malabe", "2024-03-01", ""],
        ["Chathura Fernando", "Driver", "0719876543", "912345678V", "", "", "15/06/2025", "Heavy vehicle licence"],
      ]}
      tips={[
        "NIC numbers must be unique (old 9-digit + V/X or new 12-digit).",
        "joined_on can be written 2025-06-15 or 15/06/2025 (day first).",
        "Logins and roles are not imported: open each employee and use “Create login”, so everyone gets their own temporary password.",
      ]}
      headers={["Employee", "Designation", "Phone", "NIC / joined"]}
      preview={previewEmployeeImport}
      commit={commitEmployeeImport}
      doneHref="/employees"
    />
  );
}
