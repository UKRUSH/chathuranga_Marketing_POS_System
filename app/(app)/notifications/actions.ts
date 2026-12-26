"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth/dal";
import { cacheTags, expireTags } from "@/lib/cache";
import { markAllRead, markRead, signalRead, unreadCount } from "@/lib/notifications";

/** Returns the new unread count, or null when signed out. */
export async function markNotificationsRead(ids: string[]): Promise<number | null> {
  const user = await getCurrentUser();
  if (user?.outletOnly || !user || user.mustChangePassword) return null;
  await markRead(user, Array.isArray(ids) ? ids.map(String) : []);
  afterRead(user.id);
  return unreadCount(user);
}

export async function markAllNotificationsRead(): Promise<number | null> {
  const user = await getCurrentUser();
  if (user?.outletOnly || !user || user.mustChangePassword) return null;
  await markAllRead(user);
  afterRead(user.id);
  return 0;
}

/** This user's cached bell is out of date, and their other open tabs should update their count. */
function afterRead(userId: string) {
  expireTags(cacheTags.userNotifications(userId));
  revalidatePath("/notifications");
  signalRead(userId);
}
