import { eq } from "drizzle-orm";
import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth/dal";
import { getDb, schema } from "@/lib/db";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Serves stored files (product photos) to signed-in users. File ids never change content. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/files/[id]">) {
  const user = await getCurrentUser();
  if (user?.outletOnly || !user) return new Response("Unauthorized", { status: 401 });

  const { id } = await ctx.params;
  if (!UUID_RE.test(id)) return new Response("Not found", { status: 404 });

  const db = await getDb();
  const [file] = await db
    .select({ contentType: schema.files.contentType, data: schema.files.data })
    .from(schema.files)
    .where(eq(schema.files.id, id));
  if (!file) return new Response("Not found", { status: 404 });

  return new Response(new Uint8Array(file.data), {
    headers: {
      "Content-Type": file.contentType,
      "Content-Length": String(file.data.length),
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
