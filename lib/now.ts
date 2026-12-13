import "server-only";
import { cache } from "react";

/**
 * The time of the current request, fixed once per request so every component rendering it
 * agrees (e.g. "locked" badges and "5 minutes ago" labels use the same instant).
 */
export const requestTime = cache((): number => Date.now());
