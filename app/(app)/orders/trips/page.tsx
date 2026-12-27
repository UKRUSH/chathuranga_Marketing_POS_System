import { Suspense } from "react";
import { redirect } from "next/navigation";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** "By trip" was replaced by Sample deliveries: old links open that day's samples. */
export default function Page(props: Props) {
  return (
    <Suspense fallback={null}>
      <Go {...props} />
    </Suspense>
  );
}

async function Go({ searchParams }: Props): Promise<null> {
  const sp = await searchParams;
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : "";
  redirect(date ? `/orders/samples?from=${date}&to=${date}` : "/orders/samples");
  return null;
}
