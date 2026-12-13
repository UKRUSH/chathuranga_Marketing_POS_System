import Link from "next/link";
import { ShieldOff } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function AccessDenied({ message }: { message?: string }) {
  return (
    <Card className="animate-in">
      <div className="flex flex-col items-center gap-4 px-6 py-16 text-center">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-destructive/12 text-destructive">
          <ShieldOff className="size-6" aria-hidden />
        </span>
        <div className="grid gap-1">
          <h2 className="text-lg font-bold">Access denied</h2>
          <p className="max-w-sm text-sm text-subtle">
            {message ?? "Your role doesn't include access to this page. If you need it, ask an administrator."}
          </p>
        </div>
        <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
          Back to dashboard
        </Link>
      </div>
    </Card>
  );
}
