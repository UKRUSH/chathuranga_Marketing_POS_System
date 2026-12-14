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
import { CUSTOMER_IMPORT_COLUMNS } from "@/lib/csv";
import { commitCustomerImport, previewCustomerImport } from "./actions";

export const metadata: Metadata = { title: "Import customers" };

export default function ImportCustomersPage() {
  return (
    <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-6">
      <Link href="/customers" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Customers
      </Link>
      <PageHeader
        title="Import customers"
        description="Bring in your existing customer list from a spreadsheet. Every row is checked before anything is saved; customer codes are given automatically."
      />
      <Suspense fallback={<CardSkeleton className="min-h-80" />}>
        <Guard />
      </Suspense>
    </div>
  );
}

async function Guard() {
  const { allowed } = await authorize("customers.manage");
  if (!allowed) return <AccessDenied />;
  return (
    <SpreadsheetImport
      noun="customer"
      columns={CUSTOMER_IMPORT_COLUMNS}
      example={[
        ["Sunil Perera", "Perera Stores", "0771234567", "", "12 Temple Rd, Malabe", "Malabe", "retail", "25000", ""],
        ["Nimali Silva", "", "0712345678", "0112345678", "45 Main St, Kaduwela", "Kaduwela", "wholesale", "100000", "Calls before 10 am"],
      ]}
      tips={[
        "Phone numbers must be unique — a number already in the system is reported, not duplicated. 771234567 (leading zero lost by Excel) is fixed automatically.",
        'type is "retail" or "wholesale" (retail if empty); credit_limit 0 or empty means cash only.',
        "An area name that doesn't exist yet is created.",
      ]}
      headers={["Customer", "Phone", "Area", "Type & credit"]}
      preview={previewCustomerImport}
      commit={commitCustomerImport}
      doneHref="/customers"
    />
  );
}
