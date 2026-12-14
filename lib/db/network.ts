import dns from "node:dns";
import net from "node:net";

/**
 * Makes connections to a remote PostgreSQL (Neon) reliable on slow or IPv4-only networks.
 *
 * Neon hostnames resolve to several IPv6 and IPv4 addresses. Node tries them in turn but gives
 * each attempt only 250 ms by default; from Sri Lanka a connection to Singapore takes ~400 ms and
 * IPv6 is often unreachable, so every attempt is cut short and the query fails with ETIMEDOUT
 * ("AggregateError" with one error per address). Prefer IPv4 and allow 2 s per attempt.
 */
export function tuneNetworkForRemoteDb() {
  dns.setDefaultResultOrder("ipv4first");
  net.setDefaultAutoSelectFamilyAttemptTimeout(2000);
}
