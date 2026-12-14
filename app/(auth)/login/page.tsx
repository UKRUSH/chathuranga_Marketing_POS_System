import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LockKeyhole } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/dal";
import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Card className="animate-in relative overflow-hidden shadow-[var(--shadow-raised)]">
      <div className="absolute inset-x-0 top-0 h-1 bg-[linear-gradient(90deg,var(--primary),var(--chart-2))]" aria-hidden />
      <CardContent className="grid gap-7 p-7 sm:p-9">
        <div className="flex items-start justify-between gap-4">
          <div className="grid gap-1.5">
            <p className="text-xs font-semibold tracking-[0.12em] text-primary uppercase">Welcome back</p>
            <h1 className="text-2xl font-bold tracking-tight">Sign in</h1>
            <p className="text-sm text-subtle">Use the username and password given by your administrator.</p>
          </div>
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary" aria-hidden>
            <LockKeyhole className="size-5" />
          </span>
        </div>
        <Suspense fallback={<LoginForm from="" />}>
          <LoginFormWithRedirect searchParams={searchParams} />
        </Suspense>
      </CardContent>
    </Card>
  );
}

/** Already signed in? Skip the form. Otherwise remember where the user was going. */
async function LoginFormWithRedirect({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const user = await getCurrentUser();
  if (user) redirect(user.mustChangePassword ? "/change-password" : "/dashboard");
  const { from } = await searchParams;
  return <LoginForm from={typeof from === "string" ? from : ""} />;
}
