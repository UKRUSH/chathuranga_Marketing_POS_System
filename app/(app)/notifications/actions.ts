"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/dal";
import { markAllRead, markRead, unreadCount } from "@/lib/notifications";

/** Returns the new unread count, or null when signed out. */
export async function markNotificationsRead(ids: string[]): Promise<number | null> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return null;
  await markRead(user, Array.isArray(ids) ? ids.map(String) : []);
  revalidatePath("/notifications");
  return unreadCount(user);
}

export async function markAllNotificationsRead(): Promise<number | null> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return null;
  await markAllRead(user);
  revalidatePath("/notifications");
  return 0;
}
