// Talk circle relay tests: node --test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";

const PORT = 19800 + Math.floor(Math.random() * 400);
const URL = "ws://127.0.0.1:" + PORT + "/filenymous-signal/talk";
let relay;

before(async () => {
  relay = spawn(process.execPath, [new globalThis.URL("./server.js", import.meta.url).pathname], {
    env: { ...process.env, PORT: String(PORT), RATE_LIMIT_MAX_MESSAGES: "1000" },
    stdio: "pipe",
  });
  await new Promise((ok, ko) => {
    const t = setTimeout(() => ko(new Error("relay did not start")), 10000);
    relay.stdout.on("data", d => { if (String(d).includes("listening")) { clearTimeout(t); ok(); } });
  });
});
after(() => relay?.kill());

function client() {
  const ws = new WebSocket(URL);
  const inbox = [];
  const waiters = [];
  ws.on("message", raw => {
    const msg = JSON.parse(String(raw));
    const i = waiters.findIndex(w => w.pred(msg));
    if (i >= 0) waiters.splice(i, 1)[0].ok(msg);
    else inbox.push(msg);
  });
  return {
    ws,
    inbox,
    open: () => new Promise(ok => ws.once("open", ok)),
    send: m => ws.send(JSON.stringify(m)),
    next(pred, ms = 2000) {
      const i = inbox.findIndex(pred);
      if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0]);
      return new Promise((ok, ko) => {
        const w = { pred, ok: m => { clearTimeout(t); ok(m); } };
        waiters.push(w);
        const t = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); ko(new Error("timeout")); }, ms);
      });
    },
    close: () => ws.close(),
  };
}

test("deliver fans sealed boxes out to the other members of a circle", async () => {
  const a = client(); await a.open();
  const b = client(); await b.open();
  const c = client(); await c.open();
  a.send({ v: 1, op: "join", seat: "seat-a", circles: ["circle-123456"] });
  b.send({ v: 1, op: "join", seat: "seat-b", circles: ["circle-123456"] });
  c.send({ v: 1, op: "join", seat: "seat-c", circles: ["circle-987654"] });
  assert.equal((await a.next(m => m.op === "joined")).circles[0], "circle-123456");
  await b.next(m => m.op === "joined");
  await c.next(m => m.op === "joined");
  a.send({ v: 1, op: "send", circle: "circle-123456", id: "msg-1", ts: Date.now(), box: "AAAA" });
  const got = await b.next(m => m.op === "deliver");
  assert.equal(got.circle, "circle-123456");
  assert.equal(got.box, "AAAA");
  assert.equal(got.id, "msg-1");
  await new Promise(r => setTimeout(r, 150));
  assert.equal(a.inbox.some(m => m.op === "deliver"), false);
  assert.equal(c.inbox.some(m => m.op === "deliver"), false);
  a.close(); b.close(); c.close();
});

test("sending to a circle the socket never joined is refused", async () => {
  const a = client(); await a.open();
  a.send({ v: 1, op: "send", circle: "circle-123456", box: "AAAA" });
  assert.equal((await a.next(m => m.op === "error")).error, "not-joined");
  a.close();
});

test("oversized and empty boxes are refused", async () => {
  const a = client(); await a.open();
  a.send({ v: 1, op: "join", seat: "seat-a", circles: ["circle-123456"] });
  await a.next(m => m.op === "joined");
  a.send({ v: 1, op: "send", circle: "circle-123456", box: "x".repeat(40000) });
  assert.equal((await a.next(m => m.op === "error")).error, "invalid-box");
  a.send({ v: 1, op: "send", circle: "circle-123456", box: "" });
  assert.equal((await a.next(m => m.op === "error")).error, "invalid-box");
  a.close();
});

test("unknown ops answer unknown-op, ping answers pong", async () => {
  const a = client(); await a.open();
  a.send({ v: 1, op: "dance" });
  assert.equal((await a.next(m => m.op === "error")).error, "unknown-op");
  a.send({ v: 1, op: "ping" });
  assert.equal((await a.next(m => m.op === "pong")).op, "pong");
  a.close();
});

test("a closed member is removed from the circle without side effects", async () => {
  const a = client(); await a.open();
  const b = client(); await b.open();
  a.send({ v: 1, op: "join", seat: "seat-a", circles: ["circle-123456"] });
  b.send({ v: 1, op: "join", seat: "seat-b", circles: ["circle-123456"] });
  await a.next(m => m.op === "joined");
  await b.next(m => m.op === "joined");
  b.close();
  await new Promise(r => setTimeout(r, 150));
  a.send({ v: 1, op: "ping" });
  await a.next(m => m.op === "pong");
  a.close();
});

test("invalid join frames are refused", async () => {
  const a = client(); await a.open();
  a.send({ v: 1, op: "join", seat: "", circles: ["circle-123456"] });
  assert.equal((await a.next(m => m.op === "error")).error, "invalid-join");
  a.send({ v: 1, op: "join", seat: "seat-a", circles: [] });
  assert.equal((await a.next(m => m.op === "error")).error, "invalid-join");
  a.send({ v: 1, op: "join", seat: "seat-a", circles: ["short"] });
  assert.equal((await a.next(m => m.op === "error")).error, "invalid-join");
  a.close();
});

test("re-joining replaces the previous circle set", async () => {
  const a = client(); await a.open();
  a.send({ v: 1, op: "join", seat: "seat-a", circles: ["circle-123456"] });
  await a.next(m => m.op === "joined");
  a.send({ v: 1, op: "join", seat: "seat-a", circles: ["circle-987654"] });
  assert.equal((await a.next(m => m.op === "joined")).circles[0], "circle-987654");
  a.send({ v: 1, op: "send", circle: "circle-123456", box: "AAAA" });
  assert.equal((await a.next(m => m.op === "error")).error, "not-joined");
  a.close();
});

test("health reports talk circles and sockets", async () => {
  const a = client(); await a.open();
  a.send({ v: 1, op: "join", seat: "seat-a", circles: ["circle-123456"] });
  await a.next(m => m.op === "joined");
  const res = await fetch("http://127.0.0.1:" + PORT + "/health");
  const health = await res.json();
  assert.ok(health.talk);
  assert.equal(health.talk.circles, 1);
  assert.equal(health.talk.sockets, 1);
  a.close();
});
