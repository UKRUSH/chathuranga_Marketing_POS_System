"use client";

import { useEffect } from "react";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <Card className="animate-in">
      <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-destructive/12 text-destructive">
          <TriangleAlert className="size-6" aria-hidden />
        </span>
        <div className="grid gap-1">
          <h2 className="text-lg font-bold">Something went wrong</h2>
          <p className="max-w-sm text-sm text-subtle">
            The page couldn&apos;t load. Try again; if it keeps happening, tell your administrator
            {error.digest ? ` (reference ${error.digest})` : ""}.
          </p>
        </div>
        <Button variant="outline" onClick={() => retry()}>
          <RotateCcw /> Try again
        </Button>
      </div>
    </Card>
  );
}
