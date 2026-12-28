import { circleNotify, isMuted, type ChatMessage, type DB } from "@/lib/talk/model";

const KEY = "talk-notify";

export type NotifyScope = "all" | "mentions";
export type NotifyPrefs = { on: boolean; scope: NotifyScope };

const listeners = new Set<() => void>();

export function readNotify(): NotifyPrefs {
  if (typeof localStorage === "undefined") return { on: false, scope: "all" };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "") as Partial<NotifyPrefs>;
    return { on: raw.on === true, scope: raw.scope === "mentions" ? "mentions" : "all" };
  } catch {
    return { on: false, scope: "all" };
  }
}

export function writeNotify(patch: Partial<NotifyPrefs>) {
  const next = { ...readNotify(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(next));
  listeners.forEach((fn) => fn());
}

export function subscribeNotify(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function wantsPing(db: DB, message: ChatMessage, meId: string) {
  const prefs = readNotify();
  if (!prefs.on || message.authorId === meId || message.kind === "system" || message.recalled) return false;
  if (isMuted(db, message.circleId, meId)) return false;
  const level = circleNotify(db, message.circleId, meId);
  const scope = level === "default" ? prefs.scope : level;
  if (scope === "off") return false;
  if (scope === "mentions") return message.everyone === true || (message.mentions?.includes(meId) ?? false);
  return true;
}

export async function registerTalkWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

export async function showTalkPing() {
  if (!readNotify().on || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const options: NotificationOptions = { tag: "talk", data: { url: "/" } };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) {
      await reg.showNotification("Talk", options);
      return;
    }
  } catch {
    /* fall through to the page notification */
  }
  try {
    new Notification("Talk");
  } catch {
    /* the browser refused the alert */
  }
}

export async function enableTalkAlerts() {
  writeNotify({ on: true });
  await registerTalkWorker();
  if (typeof Notification === "undefined") return "unsupported" as const;
  const perm = await Notification.requestPermission();
  if (perm === "granted") await showTalkPing();
  return perm;
}
