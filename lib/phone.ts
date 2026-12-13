/**
 * Sri Lankan phone numbers are stored in one local format (0771234567) so searching by phone
 * finds a customer however the number was typed (+94 77 123 4567, 077-123-4567…).
 */
export function normalizePhone(input: string): string {
  const digits = input.replace(/[^\d+]/g, "");
  if (digits.startsWith("+94")) return `0${digits.slice(3)}`;
  if (digits.startsWith("94") && digits.length === 11) return `0${digits.slice(2)}`;
  return digits.replace(/\+/g, "");
}

export function isValidPhone(normalized: string): boolean {
  return /^0\d{9}$/.test(normalized);
}

/** 0771234567 → 077 123 4567 */
export function formatPhone(phone: string): string {
  return /^0\d{9}$/.test(phone) ? `${phone.slice(0, 3)} ${phone.slice(3, 6)} ${phone.slice(6)}` : phone;
}
