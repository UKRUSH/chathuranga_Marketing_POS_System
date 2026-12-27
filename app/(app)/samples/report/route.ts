import { authorizeAction } from "@/lib/auth/dal";
import { audit } from "@/lib/audit";
import { sampleFilter } from "@/lib/sample-labels";
import { listSamples } from "@/lib/samples";
import { samplePdf } from "@/lib/sample-pdf";

export async function GET(request:Request) {
  const auth = await authorizeAction("samples.manage");
  if (!auth.ok) return new Response("Forbidden",{status:403});
  const parsed = sampleFilter.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return new Response("Invalid filters",{status:400});
  const rows = await listSamples(parsed.data);
  const pdf = await samplePdf(rows,parsed.data);
  await audit({actor:auth.user,action:"report.export",entityType:"sample",summary:"Sample report / "+rows.length+" records"});
  return new Response(new Uint8Array(pdf),{headers:{"Content-Type":"application/pdf",
    "Content-Disposition":'attachment; filename="samples.pdf"', "Cache-Control":"private, no-store"}});
}
