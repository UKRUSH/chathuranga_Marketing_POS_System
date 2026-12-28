import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { after } from "next/server";
import { can, ROLES, type Permission, type Role } from "@/lib/auth/permissions";
import { getDb, schema, type Database, type Transaction } from "@/lib/db";
import type { NotificationItem, NotificationType } from "@/lib/notification-labels";

/**
 * In-app notifications.
 *
 * `notify()` is called inside the same transaction as the event, so a notification only exists
 * if the change it describes was saved. Recipients are stored as roles / users / a team and
 * resolved when read, so one row serves everyone it is meant for. Open browser tabs receive new
 * notifications over Server-Sent Events (app/api/notifications/stream): this process wakes the
 * streams the change is meant for straight after it commits, and one shared check per process
 * picks up notifications created by another server instance (see the live hub below).
 */

export type Audience = {
  /** Everyone whose role holds this permission. */
  permission?: Permission | Permission[];
  roles?: Role[];
  userIds?: (string | null | undefined)[];
  /** Every member of this delivery team who has a login. */
  teamId?: string | null;
};

export type NotifyInput = {
  type: NotificationType;
  title: string;
  body?: string | null;
  href?: string | null;
  to: Audience;
  /** Who caused it — they don't get notified about their own action. */
  actor?: { id: string; fullName: string } | null;
};

export function rolesWith(permission: Permission | Permission[]): Role[] {
  const list = Array.isArray(permission) ? permission : [permission];
  return ROLES.filter((r) => list.some((p) => can(r, p)));
}

export async function notify(tx: Database | Transaction, input: NotifyInput) {
  const roles = [...new Set([...(input.to.roles ?? []), ...(input.to.permission ? rolesWith(input.to.permission) : [])])];
  const userIds = [...new Set((input.to.userIds ?? []).filter((id): id is string => !!id && id !== input.actor?.id))];
  const teamId = input.to.teamId ?? null;
  if (!roles.length && !userIds.length && !teamId) return;

  await tx.insert(schema.notifications).values({
    type: input.type,
    title: input.title.slice(0, 200),
    body: input.body?.slice(0, 500) ?? null,
    href: input.href ?? null,
    roles,
    userIds,
    teamId,
    actorId: input.actor?.id ?? null,
    actorName: input.actor?.fullName ?? null,
  });
  // Keep the table small: notifications older than 90 days are removed now and then.
  if (Math.random() < 0.02) await tx.delete(schema.notifications).where(sql`${schema.notifications.createdAt} < now() - interval '90 days'`);
  signalAfterCommit({ roles, userIds, teamId });
}

/* ---------------- live hub (one per server process) ---------------- */

/**
 * Open notification streams subscribe here instead of each polling the database:
 * - a change made in this process wakes only the streams it is meant for (role, user or team);
 * - with several server instances, set LIVE_POLL_SECONDS (e.g. 30): one shared check per process
 *   (only while a stream is open) reads the newest notification time and wakes streams behind it,
 *   which covers notifications created on another instance. Off by default — with one instance
 *   (Railway) every change is signalled in-process, and an idle app then sends the database no
 *   queries at all, so a scale-to-zero database (Neon) can sleep.
 */

type Signal = { roles: Role[]; userIds: string[]; teamId: string | null };

export type LiveSubscriber = {
  userId: string;
  role: Role;
  /** Newest notification time this stream has seen (ms). */
  since: () => number;
  wake: () => void;
};

const pollSeconds = Number(process.env.LIVE_POLL_SECONDS ?? 0);
const WATERMARK_MS = Number.isFinite(pollSeconds) && pollSeconds >= 5 ? pollSeconds * 1000 : 0;

type Hub = { subs: Set<LiveSubscriber>; timer: ReturnType<typeof setInterval> | null; newest: number; checking: boolean; lastSignalAt: number; startedAt: number };
const globalForHub = globalThis as unknown as { __cmsNotifyHub?: Hub };
const hub: Hub = (globalForHub.__cmsNotifyHub ??= { subs: new Set(), timer: null, newest: 0, checking: false, lastSignalAt: 0, startedAt: Date.now() });
// A hub kept across a dev hot-reload may predate these fields.
hub.lastSignalAt ??= 0;
hub.startedAt ??= Date.now();

function matches(sub: LiveSubscriber, signal: Signal) {
  // Team membership is resolved when the stream reads, so any team notification wakes everyone.
  return !!signal.teamId || signal.userIds.includes(sub.userId) || signal.roles.includes(sub.role);
}

function dispatch(signal: Signal) {
  hub.lastSignalAt = Date.now();
  for (const sub of hub.subs) if (matches(sub, signal)) sub.wake();
}

async function checkWatermark() {
  if (hub.checking || !hub.subs.size) return;
  hub.checking = true;
  try {
    const db = await getDb();
    const result = await db.execute<{ newest: string | Date | null }>(sql`select max(created_at) as newest from notifications`);
    const newest = result.rows[0]?.newest ? new Date(result.rows[0].newest).getTime() : 0;
    if (newest > hub.newest) {
      hub.newest = newest;
      for (const sub of hub.subs) if (sub.since() < newest) sub.wake();
    }
  } catch {
    // Database busy: the next round tries again.
  } finally {
    hub.checking = false;
  }
}

/** Register an open stream; returns the unsubscribe function. */
export function subscribeLive(sub: LiveSubscriber): () => void {
  hub.subs.add(sub);
  if (WATERMARK_MS) hub.timer ??= setInterval(() => void checkWatermark(), WATERMARK_MS);
  return () => {
    hub.subs.delete(sub);
    if (!hub.subs.size && hub.timer) {
      clearInterval(hub.timer);
      hub.timer = null;
    }
  };
}

/**
 * Could a stream that has seen everything up to `since` (ms) be missing something? False only when
 * this process has run since before `since` and signalled nothing after it (single instance), so a
 * reconnecting tab can skip its catch-up reads. Always true when cross-instance polling is on.
 */
export function mayHaveMissed(since: number) {
  return !!WATERMARK_MS || !Number.isFinite(since) || since < hub.startedAt || hub.lastSignalAt >= since;
}

function signalAfterCommit(signal: Signal) {
  const emit = () => dispatch(signal);
  try {
    // Runs once the request has finished — the transaction has committed by then.
    after(emit);
  } catch {
    // Outside a request (scripts): emit shortly.
    setTimeout(emit, 300);
  }
}

/** A user read notifications: update the unread count in their other open tabs. */
export function signalRead(userId: string) {
  dispatch({ roles: [], userIds: [userId], teamId: null });
}

/* ---------------- reading ---------------- */

type Reader = { id: string; role: Role; employeeId: string };

/** Notifications this user may see (table alias `n`). */
function visibleTo(user: Reader): SQL {
  return sql`n.actor_id is distinct from ${user.id}::uuid
    and n.created_at >= (select u.created_at from users u where u.id = ${user.id}::uuid)
    and (${user.id}::uuid = any(n.user_ids)
         or ${user.role}::user_role = any(n.roles)
         or n.team_id in (select tm.team_id from team_members tm where tm.employee_id = ${user.employeeId}::uuid))`;
}

type Row = { id: string; type: string; title: string; body: string | null; href: string | null; actor_name: string | null; created_at: string | Date; read: boolean };

const toItem = (r: Row): NotificationItem => ({
  id: r.id,
  type: r.type,
  title: r.title,
  body: r.body,
  href: r.href,
  actorName: r.actor_name,
  createdAt: new Date(r.created_at).toISOString(),
  read: !!r.read,
});

const SELECT = sql`select n.id, n.type, n.title, n.body, n.href, n.actor_name, n.created_at,
  exists (select 1 from notification_reads r where r.notification_id = n.id and r.user_id = `;

export async function listNotifications(user: Reader, opts: { limit?: number; offset?: number; unreadOnly?: boolean; group?: string[] } = {}) {
  const db = await getDb();
  const limit = Math.min(opts.limit ?? 20, 100);
  const filters: SQL[] = [visibleTo(user)];
  if (opts.unreadOnly) filters.push(sql`not exists (select 1 from notification_reads r where r.notification_id = n.id and r.user_id = ${user.id}::uuid)`);
  if (opts.group?.length) filters.push(sql`n.type in (${sql.join(opts.group.map((t) => sql`${t}`), sql`, `)})`);
  const where = sql.join(filters, sql` and `);
  const [list, total] = await Promise.all([
    db.execute<Row>(sql`${SELECT}${user.id}::uuid) as read from notifications n where ${where} order by n.created_at desc limit ${limit} offset ${opts.offset ?? 0}`),
    db.execute<{ n: string }>(sql`select count(*) as n from notifications n where ${where}`),
  ]);
  return { items: list.rows.map(toItem), total: Number(total.rows[0]?.n ?? 0) };
}

export async function unreadCount(user: Reader): Promise<number> {
  const db = await getDb();
  const result = await db.execute<{ n: string }>(
    sql`select count(*) as n from notifications n where ${visibleTo(user)}
        and not exists (select 1 from notification_reads r where r.notification_id = n.id and r.user_id = ${user.id}::uuid)`,
  );
  return Number(result.rows[0]?.n ?? 0);
}

export type NotificationTypeStats = { type: string; total: number; unread: number; today: number };

/** Per-type counts of what this user can see: total, unread and created today (Colombo time). */
export async function notificationStats(user: Reader): Promise<NotificationTypeStats[]> {
  const db = await getDb();
  const result = await db.execute<{ type: string; total: string; unread: string; today: string }>(
    sql`select n.type,
          count(*) as total,
          count(*) filter (where not exists (select 1 from notification_reads r where r.notification_id = n.id and r.user_id = ${user.id}::uuid)) as unread,
          count(*) filter (where n.created_at >= (date_trunc('day', now() at time zone 'Asia/Colombo') at time zone 'Asia/Colombo')) as today
        from notifications n where ${visibleTo(user)}
        group by n.type`,
  );
  return result.rows.map((r) => ({ type: r.type, total: Number(r.total), unread: Number(r.unread), today: Number(r.today) }));
}

/** Newest first, created after `since` (used by the live stream). */
export async function notificationsSince(user: Reader, since: Date, limit = 20): Promise<NotificationItem[]> {
  const db = await getDb();
  const result = await db.execute<Row>(
    sql`${SELECT}${user.id}::uuid) as read from notifications n
        where ${visibleTo(user)} and n.created_at > ${since.toISOString()}::timestamptz
        order by n.created_at desc limit ${limit}`,
  );
  return result.rows.map(toItem);
}

/** Marks the given notifications (only ones this user can see) as read. */
export async function markRead(user: Reader, ids: string[]) {
  const valid = ids.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 200);
  if (!valid.length) return;
  const db = await getDb();
  await db.execute(sql`insert into notification_reads (notification_id, user_id)
    select n.id, ${user.id}::uuid from notifications n
     where n.id in (${sql.join(valid.map((id) => sql`${id}::uuid`), sql`, `)}) and ${visibleTo(user)}
    on conflict do nothing`);
}

export async function markAllRead(user: Reader) {
  const db = await getDb();
  await db.execute(sql`insert into notification_reads (notification_id, user_id)
    select n.id, ${user.id}::uuid from notifications n where ${visibleTo(user)}
    on conflict do nothing`);
}
