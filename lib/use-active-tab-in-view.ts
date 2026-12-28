"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * On phones a tab bar scrolls sideways, so the selected tab (e.g. "Stock take", the 6th of 7) can
 * start off-screen. This scrolls the bar — only the bar, never the page — until the tab marked
 * `aria-current="page"` is in view. Re-runs when `key` (usually the pathname) changes.
 */
export function useActiveTabInView<T extends HTMLElement>(key: string) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const bar = ref.current;
    const tab = bar?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!bar || !tab || bar.scrollWidth <= bar.clientWidth) return;
    const left = tab.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft;
    const right = left + tab.offsetWidth;
    if (left >= bar.scrollLeft && right <= bar.scrollLeft + bar.clientWidth) return;
    // Centre it, so the tabs on either side show there is more to swipe to.
    bar.scrollLeft = Math.max(0, left - (bar.clientWidth - tab.offsetWidth) / 2);
  }, [key]);
  return ref;
}
