import "server-only";
import { schema, type Database, type Transaction } from "@/lib/db";

/**
 * Binary file storage in PostgreSQL. Photos are resized in the browser before upload
 * (≈100–400 KB each), so keeping them in the database avoids a second storage service and
 * means database backups include them.
 */

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

/** Detects the real image type from the file's first bytes (never trust the browser's label). */
export function sniffImageType(data: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "image/png";
  if (data.length > 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP")
    return "image/webp";
  return null;
}

export async function saveFile(
  db: Database | Transaction,
  file: { contentType: string; data: Buffer; createdById: string },
): Promise<string> {
  const [row] = await db
    .insert(schema.files)
    .values({ contentType: file.contentType, sizeBytes: file.data.length, data: file.data, createdById: file.createdById })
    .returning({ id: schema.files.id });
  return row.id;
}

export { fileUrl } from "./files-url";
