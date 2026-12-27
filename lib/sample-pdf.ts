import "server-only";
import PDFDocument from "pdfkit";
import { existsSync } from "node:fs";
import path from "node:path";
import { BUSINESS } from "@/lib/business";
import { formatDateTime } from "@/lib/format";
import { formatQty } from "@/lib/products";
import { sampleLabels } from "@/lib/sample-labels";
import type { listSamples } from "@/lib/samples";

export function samplePdf(rows:Awaited<ReturnType<typeof listSamples>>,filters:Parameters<typeof listSamples>[0]) {
  // Match the reserved header and footer in the A4 print template.
  const pdf = new PDFDocument({size:"A4",autoFirstPage:false,
    margins:{top:156,bottom:145,left:40,right:40},info:{Title:"Sample report",Author:BUSINESS.name}});
  const chunks:Buffer[] = [];
  const done = new Promise<Buffer>((resolve,reject)=>{
    pdf.on("data",chunk=>chunks.push(chunk));
    pdf.on("end",()=>resolve(Buffer.concat(chunks)));
    pdf.on("error",reject);
  });
  const letterhead = path.join(process.cwd(),"public",BUSINESS.letterhead);
  pdf.on("pageAdded",()=>{
    pdf.image(letterhead,0,0,{width:pdf.page.width,height:pdf.page.height});
  });
  pdf.addPage();
  const remaining = ()=>pdf.page.height-pdf.page.margins.bottom-pdf.y;
  const font = process.env.SAMPLE_REPORT_FONT || "C:/Windows/Fonts/iskpota.ttf";
  // This is a host-installed font outside the application bundle.
  const unicode = existsSync(/* turbopackIgnore: true */ font);
  if (unicode) pdf.registerFont("local",font);
  function text(value:string,size=10,bold=false) {
    const local = unicode && /[^\x00-\xff]/.test(value);
    pdf.font(local?"local":bold?"Helvetica-Bold":"Helvetica").fontSize(size).text(value,{lineGap:2});
  }
  const navy = "#183665";
  pdf.fillColor(navy);
  text("Sample report",22,true);
  text([filters.from||"Beginning",filters.to||"Latest","Sri Lanka time",filters.q,filters.status].filter(Boolean).join("  /  "));
  pdf.moveDown(0.5);
  text(Object.entries(sampleLabels).map(([key,label])=>label+" "+rows.filter(r=>r.sample.status===key).length).join("      "),10,true);
  if (!rows.length) text("No samples match the selected filters.");
  for (const {sample:s,bill,plan} of rows) {
    if (remaining()<175) pdf.addPage();
    pdf.moveDown();
    pdf.moveTo(40,pdf.y).lineTo(555,pdf.y).strokeColor("#c3d4e6").stroke();
    pdf.moveDown(0.6);
    pdf.fillColor(navy);
    text("SMP-"+s.number+"  /  "+s.packageName+"  /  "+sampleLabels[s.status],12,true);
    pdf.fillColor("#202936");
    const c = s.customer;
    text("Issued "+formatDateTime(s.issuedAt)+" by "+s.issuer);
    text([c.code,c.name,c.shop,c.type,c.phone,c.phone2,c.nic].filter(Boolean).join(" / "),10,true);
    text([c.address,c.area,c.routeCode,c.route||"Route unassigned",c.stop?"Stop "+c.stop:""].filter(Boolean).join(" / "));
    if (bill) text([bill,plan].filter(Boolean).join(" / "));
    pdf.moveDown(0.3);
    for (const l of s.lines) {
      if (remaining()<25) {pdf.addPage();text("SMP-"+s.number+" (continued)",10,true);}
      text("  "+l.name+"   x   "+formatQty(l.quantity,l.unit));
    }
    if (s.completedAt) text(sampleLabels[s.status]+" on "+formatDateTime(s.completedAt)+" by "+s.handler,10,true);
  }
  pdf.end();
  return done;
}
