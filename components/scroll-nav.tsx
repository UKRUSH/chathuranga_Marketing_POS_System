"use client";

import type { ComponentProps } from "react";
import { useActiveTabInView } from "@/lib/use-active-tab-in-view";

/**
 * A sideways-scrolling chip / tab bar (`<nav>`) that keeps the selected item (`aria-current="page"`)
 * in view on phones. `current` is the selected value; the bar re-centres when it changes.
 */
export function ScrollNav({ current, ...props }: ComponentProps<"nav"> & { current: string | null | undefined }) {
  const ref = useActiveTabInView<HTMLElement>(current ?? "");
  return <nav ref={ref} {...props} />;
}
