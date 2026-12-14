import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import { notFound } from "next/navigation";
import { PrintButton, PrintPortal } from "@/components/print-portal";
import { Receipt } from "@/components/receipt";
import { getSaleByToken } from "@/lib/data/pos";

export const metadata: Metadata = { title: "Receipt", robots: { index: false, follow: false } };

/** The customer's copy of a receipt, opened from a shared link. No sign-in needed. */
export default function PublicReceiptPage({ params }: PageProps<"/r/[token]">) {
  return (
    <main className="min-h-dvh bg-neutral-100 px-3 py-6 sm:py-10">
      <div className="mx-auto grid max-w-[210mm] gap-4">
        <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-white" />}>
          <PublicReceipt params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function PublicReceipt({ params }: Pick<PageProps<"/r/[token]">, "params">) {
  const { token } = await params;
  // A shared link is always read at request time (the database reads the clock).
  await io();
  const data = await getSaleByToken(token);
  if (!data) notFound();
  return (
    <>
      <div className="overflow-x-auto rounded-xl shadow-lg">
        <Receipt data={data} width="a4" />
      </div>
      <div className="flex justify-center print:hidden">
        <PrintButton label="Print or save as PDF" variant="primary" />
      </div>
      <PrintPortal>
        <Receipt data={data} width="a4" />
      </PrintPortal>
    </>
  );
}
