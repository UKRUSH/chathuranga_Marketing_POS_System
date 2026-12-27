"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Eye, EyeOff } from "lucide-react";

const StatVisibility = createContext(false);

export function DashboardStats({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const label = visible ? "Hide statistics" : "Show statistics";

  return (
    <section className="grid grid-cols-1 gap-3" aria-labelledby="dash-today">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">{heading}</div>
        <button
          type="button"
          onClick={() => setVisible((value) => !value)}
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-subtle transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
          aria-label={label}
          title={label}
        >
          {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      <StatVisibility.Provider value={visible}>{children}</StatVisibility.Provider>
    </section>
  );
}

export function StatDetails({ children, hasChart }: { children: ReactNode; hasChart: boolean }) {
  if (useContext(StatVisibility)) return children;

  return (
    <>
      <div className="grid gap-1.5">
        <p className="text-xl font-extrabold tracking-widest sm:text-[26px]">
          <span aria-hidden>••••••</span>
          <span className="sr-only">Statistics hidden</span>
        </p>
        <div className="min-h-5" />
      </div>
      {hasChart && <div className="-mb-1 h-7" />}
    </>
  );
}
