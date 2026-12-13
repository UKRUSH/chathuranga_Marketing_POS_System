import Link from "next/link";
import { Compass } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <div className="surface animate-in flex max-w-md flex-col items-center gap-4 rounded-xl px-8 py-12 text-center">
        <span className="flex size-14 items-center justify-center rounded-lg bg-primary/12 text-primary">
          <Compass className="size-6" aria-hidden />
        </span>
        <div className="grid gap-1">
          <h1 className="text-xl font-extrabold">Page not found</h1>
          <p className="text-sm text-subtle">The page you&apos;re looking for doesn&apos;t exist or has been moved.</p>
        </div>
        <Link href="/dashboard" className={buttonVariants()}>
          Go to dashboard
        </Link>
      </div>
    </main>
  );
}
