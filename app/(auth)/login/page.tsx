import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/dal";
import { Card, CardContent } from "@/components/ui/card";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Card className="animate-in overflow-hidden shadow-[var(--shadow-card-hover)]">
      <CardContent className="grid gap-7 p-7 sm:p-9">
        <div className="grid gap-1.5">
          <h1 className="text-2xl font-bold tracking-tight">Sign in</h1>
          <p className="text-sm text-subtle">Use the username and password given by your administrator.</p>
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
