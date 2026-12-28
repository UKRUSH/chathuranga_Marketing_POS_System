/**
 * The business details printed on every invoice, receipt and note.
 * Defaults match the company letterhead (public/brand/letterhead.png, from the Canva A4 PDF in
 * public/). Address, phone and email can be overridden with NEXT_PUBLIC_BUSINESS_* (see .env.example).
 */
const env = (value: string | undefined, fallback: string) => value?.trim() || fallback;

export const BUSINESS = {
  name: "Chathuranga Marketing Service",
  /** Sinhala trading name, as on the letterhead (ZWJ after ර් gives the repaya, drawn over the next letter). */
  nameSi: "චතුරංග මාර්‍කටින් සර්‍විස්",
  tagline: "Marketing & Distribution",
  regNo: "3/10/35/2017-11-15-28",
  address: env(process.env.NEXT_PUBLIC_BUSINESS_ADDRESS, "සුමිහිරිගම, මී ඇල්ල, වලස්මුල්ල"),
  phone: env(process.env.NEXT_PUBLIC_BUSINESS_PHONE, "076 52 83 867 / 077 58 46 525 / 077 84 88 141 / 074 05 12 060 / 077 39 15 464"),
  email: env(process.env.NEXT_PUBLIC_BUSINESS_EMAIL, "buddhikac433@gmail.com"),
  /** Company logo (round badge, transparent corners) — app header and thermal receipts. */
  logo: "/brand/cms-logo.png",
  /** CMS Group logo (house + "CMS GROUP", 600×432, from public/CMS-Group-Square-4K.png) — outlet bill. */
  groupLogo: "/brand/cms-group-logo.png",
  /** Full A4 letterhead (header, watermark, footer) behind every A4 printed document. */
  letterhead: "/brand/letterhead.png",
  /** Just the letterhead's header band, without its rule — for the report PDFs (landscape). */
  letterheadHeader: "/brand/letterhead-header.png",
};
