import { createFileRoute } from "@tanstack/react-router";
import { CircleDesk } from "@/components/talk/circle-desk";
import { Shell } from "@/components/talk/shell";
import { useTalk } from "@/lib/talk/use-talk";
import { canEnter } from "@/lib/talk/guards";

export const Route = createFileRoute("/cercle/$id")({ component: CirclePage });

function CirclePage() {
  const { id } = Route.useParams();
  const talk = useTalk();
  const guard = canEnter(id);
  if (!guard.ok) {
    return (
      <Shell>
        <p className="text-muted px-4 py-6 text-sm">
          {guard.reason === "closed" ? "Ce cercle est fermé." : "Tu n’es pas dans ce cercle."}
        </p>
      </Shell>
    );
  }
  return (
    <Shell dock>
      {talk ? <CircleDesk id={id} talk={talk} /> : <p className="text-muted px-4 py-6 text-sm">Ouverture du cercle.</p>}
    </Shell>
  );
}
