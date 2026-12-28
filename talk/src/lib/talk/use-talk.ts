import { useEffect, useState } from "react";
import { currentProfile, ensure, subscribe, type DB, type Profile } from "@/lib/talk/model";
import { registerTalkWorker, showTalkPing, wantsPing } from "@/lib/talk/notify";
import { bindRelay, startRelay, subscribeRelay } from "@/lib/talk/relay";

export type TalkState = { db: DB; me: Profile };

export function useTalk(): TalkState | null {
  const [state, setState] = useState<TalkState | null>(null);
  useEffect(() => {
    const read = () => {
      const db = ensure();
      setState({ db, me: currentProfile(db) });
    };
    const pull = () => {
      read();
      const db = ensure();
      bindRelay(
        db.circles
          .filter((circle) => circle.allowRelay !== false)
          .map((circle) => ({ id: circle.id, secret: circle.inviteSecret })),
      );
      const me = currentProfile(db);
      const fresh = db.messages.some((message) => message.ts > seen && wantsPing(db, message, me.id));
      seen = Date.now();
      if (fresh && document.hidden) void showTalkPing();
    };
    let seen = Date.now();
    pull();
    startRelay();
    void registerTalkWorker();
    return subscribe(pull);
  }, []);
  return state;
}

export function useRelayOpen() {
  const [up, setUp] = useState(false);
  useEffect(() => subscribeRelay(setUp), []);
  return up;
}

type Wire = { kind?: "here" | "typing"; id?: string; name?: string; circleId?: string; at?: number };

export function signalTyping(meId: string, name: string, circleId: string) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel("filenymous-talk-here");
  channel.postMessage({ kind: "typing", id: meId, name, circleId, at: Date.now() } satisfies Wire);
  channel.close();
}

export function useRoom(meId?: string, circleId?: string) {
  const [online, setOnline] = useState<string[]>([]);
  const [typing, setTyping] = useState<string[]>([]);
  useEffect(() => {
    if (!meId || !circleId) return;
    const channel = new BroadcastChannel("filenymous-talk-here");
    const seen = new Map<string, number>();
    const writing = new Map<string, { name: string; at: number }>();
    const publish = () => {
      const now = Date.now();
      setOnline([...seen.entries()].filter(([, at]) => now - at < 7000).map(([id]) => id));
      setTyping(
        [...writing.entries()].filter(([, item]) => now - item.at < 4000).map(([, item]) => item.name).filter(Boolean),
      );
    };
    const beat = () => channel.postMessage({ kind: "here", id: meId, circleId, at: Date.now() } satisfies Wire);
    channel.onmessage = (event: MessageEvent<Wire>) => {
      const message = event.data;
      if (!message?.id || message.id === meId || message.circleId !== circleId) return;
      if (message.kind === "typing") writing.set(message.id, { name: message.name ?? "", at: message.at ?? Date.now() });
      else seen.set(message.id, message.at ?? Date.now());
      publish();
    };
    beat();
    const timer = window.setInterval(() => {
      beat();
      publish();
    }, 2500);
    return () => {
      window.clearInterval(timer);
      channel.close();
    };
  }, [meId, circleId]);
  return { online, typing };
}
