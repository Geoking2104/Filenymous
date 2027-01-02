import { applyRelay, currentProfile, ensure, setOutbound, setShip } from "@/lib/talk/model";

type CircleLink = { id: string; secret: string };

const enc = new TextEncoder();
const dec = new TextDecoder();
const keys = new Map<string, CryptoKey>();
const links = new Map<string, string>();
let linkSig = "";
let socket: WebSocket | null = null;
let open = false;
let connecting = false;
let timer = 0;
let backoff = 1000;
const listeners = new Set<(up: boolean) => void>();
const queue: { circle: string; id: string; ts: number; box: string }[] = [];

function setOpen(up: boolean) {
  open = up;
  listeners.forEach((fn) => fn(up));
}

export function subscribeRelay(fn: (up: boolean) => void) {
  listeners.add(fn);
  fn(open);
  return () => {
    listeners.delete(fn);
  };
}

export function bindRelay(next: CircleLink[]) {
  const sig = next.map((link) => link.id).join("\n");
  links.clear();
  for (const link of next) {
    if (link.id && link.secret) links.set(link.id, link.secret);
  }
  if (sig === linkSig) return;
  linkSig = sig;
  if (open) sendJoin();
}

async function keyFor(secret: string) {
  const cached = keys.get(secret);
  if (cached) return cached;
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: enc.encode("filenymous-talk-ws-v1"), iterations: 10_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  keys.set(secret, key);
  return key;
}

function bytesToB64(bytes: Uint8Array) {
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function b64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function seal(payload: Record<string, unknown>, secret: string) {
  const key = await keyFor(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = payload;
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(plain))));
  const packed = new Uint8Array(iv.length + cipher.length);
  packed.set(iv, 0);
  packed.set(cipher, iv.length);
  return bytesToB64(packed);
}

async function openBox(box: string, secret: string): Promise<Record<string, unknown> | null> {
  try {
    const packed = b64ToBytes(box);
    if (packed.length < 13) return null;
    const key = await keyFor(secret);
    const iv = packed.slice(0, 12);
    const cipher = packed.slice(12);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher);
    const data = JSON.parse(dec.decode(plain)) as Record<string, unknown>;
    if (!data || typeof data !== "object") return null;
    return data;
  } catch {
    return null;
  }
}

function sendJoin() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  const me = currentProfile(ensure());
  socket.send(JSON.stringify({ v: 1, op: "join", seat: me.id, circles: [...links.keys()] }));
}

function flush() {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  while (queue.length) {
    const item = queue.shift();
    if (!item || !links.has(item.circle)) continue;
    socket.send(JSON.stringify({ v: 1, op: "send", ...item }));
  }
}

async function publish(circleId: string, secret: string, payload: Record<string, unknown>, id: string) {
  if (typeof payload.body === "string" && payload.body.length > 4000) return;
  if (!links.has(circleId)) links.set(circleId, secret);
  const box = await seal(payload, secret);
  queue.push({ circle: circleId, id, ts: Date.now(), box });
  if (queue.length > 20) queue.shift();
  flush();
}

const DEFAULT_RELAY_URL = "wss://www.opendpe.net/filenymous-signal/talk";

function relayUrl() {
  const configured = import.meta.env.VITE_TALK_RELAY_URL as string | undefined;
  if (typeof configured === "string" && configured) return configured;
  if (import.meta.env.DEV) {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}/api/talk`;
  }
  return DEFAULT_RELAY_URL;
}

function connect() {
  if (connecting || socket) return;
  connecting = true;
  if (import.meta.env.DEV && !import.meta.env.VITE_TALK_RELAY_URL) {
    // Dev only: connect just when a local /api/talk probe answers.
    void fetch("/api/talk", { headers: { accept: "application/json" } })
      .then((res) => res.text())
      .then((text) => {
        connecting = false;
        if (!text.startsWith("{")) return;
        openRelay();
      })
      .catch(() => {
        connecting = false;
      });
    return;
  }
  connecting = false;
  openRelay();
}

function openRelay() {
      const next = new WebSocket(relayUrl());
      socket = next;
      next.onopen = () => {
        backoff = 1000;
        setOpen(true);
        sendJoin();
        flush();
      };
      next.onmessage = (event) => {
        void onFrame(String(event.data));
      };
      next.onclose = () => {
        if (socket === next) socket = null;
        setOpen(false);
        window.clearTimeout(timer);
        timer = window.setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, 15_000);
      };
      next.onerror = () => next.close();
}

async function onFrame(raw: string) {
  let frame: { v?: number; op?: string; circle?: string; box?: string };
  try {
    frame = JSON.parse(raw) as typeof frame;
  } catch {
    return;
  }
  if (frame.v !== 1 || frame.op !== "deliver" || !frame.circle || !frame.box) return;
  const secret = links.get(frame.circle);
  if (!secret) return;
  const plain = await openBox(frame.box, secret);
  if (!plain) return;
  applyRelay(frame.circle, plain);
}

let started = false;

export function startRelay() {
  if (started || typeof window === "undefined") return;
  started = true;
  setOutbound((message, secret) => {
    if (message.kind === "image" || message.kind === "audio" || message.kind === "video" || message.recalled) return;
    void publish(
      message.circleId,
      secret,
      {
        t: "msg",
        id: message.id,
        authorId: message.authorId,
        authorName: message.authorName,
        body: message.body,
        ts: message.ts,
        replyTo: message.replyTo,
        mentions: message.mentions,
        forwardedFrom: message.forwardedFrom,
        everyone: message.everyone,
        kind: message.kind,
        location: message.location,
      },
      message.id,
    );
  });
  setShip((circleId, secret, payload, id) => {
    void publish(circleId, secret, payload as Record<string, unknown>, id);
  });
  connect();
  window.setInterval(() => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ v: 1, op: "ping" }));
  }, 20_000);
}
