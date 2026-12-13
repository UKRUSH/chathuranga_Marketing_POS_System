import "server-only";
import { headers } from "next/headers";

export type RequestMeta = { ipAddress: string | null; userAgent: string | null };

/** Client IP and device string for audit logs and session lists. */
export async function getRequestMeta(): Promise<RequestMeta> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  const ipAddress = forwarded || h.get("x-real-ip") || null;
  const userAgent = h.get("user-agent")?.slice(0, 400) || null;
  return { ipAddress, userAgent };
}
