"use client";

import { useLayoutEffect, useRef } from "react";

/**
 * Gives every body cell its column heading as `data-label`, which the phone layout of <Table>
 * shows next to the value (see `.rt` in globals.css). Kept in sync when rows change.
 * Headings that are only for screen readers (`sr-only`) or empty don't produce a label.
 */
export function TableLabels() {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const table = ref.current?.parentElement?.querySelector<HTMLTableElement>(":scope > table");
    if (!table) return;

    const apply = () => {
      const heads: string[] = [];
      for (const th of table.querySelectorAll<HTMLTableCellElement>("thead tr:last-child > *")) {
        const hidden = th.classList.contains("sr-only") || !!th.querySelector(":scope > .sr-only:only-child");
        const text = hidden ? "" : (th.textContent ?? "").replace(/\s+/g, " ").trim();
        for (let i = 0; i < (th.colSpan || 1); i++) heads.push(i === 0 ? text : "");
      }
      for (const tr of table.querySelectorAll<HTMLTableRowElement>(":scope > tbody > tr, :scope > tfoot > tr")) {
        let column = 0;
        for (const cell of tr.children as HTMLCollectionOf<HTMLTableCellElement>) {
          const label = cell.colSpan > 1 ? "" : (heads[column] ?? "");
          if (label) {
            if (cell.dataset.label !== label) cell.dataset.label = label;
          } else if (cell.dataset.label) {
            delete cell.dataset.label;
          }
          column += cell.colSpan || 1;
        }
      }
    };

    apply();
    // Rows added or replaced on the client (filters, live updates) get labels too.
    const observer = new MutationObserver(apply);
    observer.observe(table, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return <span ref={ref} hidden />;
}
