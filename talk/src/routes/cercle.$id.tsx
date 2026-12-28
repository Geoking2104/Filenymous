import { createFileRoute } from "@tanstack/react-router";
import { CircleDesk } from "@/components/talk/circle-desk";
import { Shell } from "@/components/talk/shell";
import { useTalk } from "@/lib/talk/use-talk";

export const Route = createFileRoute("/cercle/$id")({ component: CirclePage });

function CirclePage() {
  const { id } = Route.useParams();
  const talk = useTalk();
  return (
    <Shell dock>
      {talk ? <CircleDesk id={id} talk={talk} /> : <p className="text-muted px-4 py-6 text-sm">Ouverture du cercle.</p>}
    </Shell>
  );
}
