import { Suspense } from "react";
import { TeamRedirect } from "../../team-redirect";

export default function TeamPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={null}>
      <TeamRedirect params={params} />
    </Suspense>
  );
}
