/**
 * The business details printed on every invoice, receipt and note.
 * Address, phone and email come from NEXT_PUBLIC_BUSINESS_* (see .env.example) so they can be
 * changed without a code change; any that are empty are simply left off the letterhead.
 */
export const BUSINESS = {
  name: "Chathuranga Marketing Service",
  tagline: "Marketing & Distribution",
  address: process.env.NEXT_PUBLIC_BUSINESS_ADDRESS?.trim() ?? "",
  phone: process.env.NEXT_PUBLIC_BUSINESS_PHONE?.trim() ?? "",
  email: process.env.NEXT_PUBLIC_BUSINESS_EMAIL?.trim() ?? "",
  /** Company logo (round badge, transparent corners) — app header, letterheads and receipts. */
  logo: "/brand/cms-logo.png",
};

/** "Address · Tel 077… · email" — the contact line under the business name, or "" when none are set. */
export function businessContactLine(): string {
  return [BUSINESS.address, BUSINESS.phone && `Tel ${BUSINESS.phone}`, BUSINESS.email].filter(Boolean).join(" · ");
}
