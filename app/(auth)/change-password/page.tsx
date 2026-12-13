import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { logout } from "@/app/actions/auth";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CardSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";

export const metadata: Metadata = { title: "Set a new password" };

export default function ChangePasswordPage() {
  return (
    <Suspense fallback={<CardSkeleton />}>
      <ForcedPasswordChange />
    </Suspense>
  );
}

async function ForcedPasswordChange() {
  const user = await requireUser({ allowPendingPasswordChange: true });
  if (!user.mustChangePassword) redirect("/profile");

  return (
    <Card className="animate-in">
      <CardContent className="grid gap-6 p-7 sm:p-8">
        <div className="grid gap-3">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-warning/20 text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]">
            <ShieldAlert className="size-6" aria-hidden />
          </span>
          <div className="grid gap-1.5">
            <h1 className="text-2xl font-extrabold tracking-tight">Set your own password</h1>
            <p className="text-sm text-subtle">
              Hi {user.fullName.split(" ")[0]}, you are using a temporary password. Choose a new one that only you know
              before continuing.
            </p>
          </div>
        </div>
        <ChangePasswordForm submitLabel="Save and continue" />
        <form action={logout} className="border-t border-glass-border pt-4">
          <Button type="submit" variant="link" size="sm" className="text-subtle">
            Not you? Sign out
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
