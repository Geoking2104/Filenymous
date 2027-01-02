// Talk circle relay: optional fan-out of sealed AES-GCM envelopes between the
// online members of a circle. Boxes are sealed client-side with a per-circle
// secret; the server only routes them and never stores anything. Circle
// membership lives in RAM and disappears with the sockets. No IP logging.

const CIRCLE_ID = /^[A-Za-z0-9_-]{6,64}$/;
const SEAT_ID = /^[A-Za-z0-9_-]{1,64}$/;

export function createTalk(options) {
  const opts = options || {};
  const maxBoxBytes = opts.maxBoxBytes || 32768;
  const maxCirclesPerJoin = opts.maxCirclesPerJoin || 64;
  const maxSocketsPerCircle = opts.maxSocketsPerCircle || 32;
  const circles = new Map();

  function reply(ws, msg) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  }

  function isTalkPath(url) {
    const path = String(url || "/").split("?")[0].replace(/^\/filenymous-signal/, "");
    return path === "/talk" || path === "/talk/" || path === "/api/talk";
  }

  function leave(ws) {
    const joined = ws.talkCircles;
    if (!joined) return;
    ws.talkCircles = undefined;
    ws.talkSeat = undefined;
    for (const id of joined) {
      const set = circles.get(id);
      if (!set) continue;
      set.delete(ws);
      if (!set.size) circles.delete(id);
    }
  }

  function join(ws, msg) {
    const seat = msg.seat;
    const list = msg.circles;
    if (!SEAT_ID.test(String(seat || "")) || !Array.isArray(list)) {
      reply(ws, { v: 1, op: "error", error: "invalid-join" });
      return;
    }
    const ids = [];
    for (const item of list) {
      const id = String(item);
      if (!CIRCLE_ID.test(id) || ids.includes(id)) {
        reply(ws, { v: 1, op: "error", error: "invalid-join" });
        return;
      }
      ids.push(id);
    }
    if (!ids.length || ids.length > maxCirclesPerJoin) {
      reply(ws, { v: 1, op: "error", error: "invalid-join" });
      return;
    }
    for (const id of ids) {
      const set = circles.get(id);
      if (set && !set.has(ws) && set.size >= maxSocketsPerCircle) {
        reply(ws, { v: 1, op: "error", error: "circle-full", circle: id });
        return;
      }
    }
    leave(ws);
    ws.talkSeat = String(seat);
    ws.talkCircles = new Set(ids);
    for (const id of ids) {
      const set = circles.get(id) || new Set();
      set.add(ws);
      circles.set(id, set);
    }
    reply(ws, { v: 1, op: "joined", seat: ws.talkSeat, circles: ids });
  }

  function deliver(ws, msg) {
    const circle = msg.circle;
    const box = msg.box;
    const joined = ws.talkCircles;
    if (!joined || !CIRCLE_ID.test(String(circle || "")) || !joined.has(circle)) {
      reply(ws, { v: 1, op: "error", error: "not-joined", circle: circle });
      return;
    }
    if (typeof box !== "string" || !box.length || box.length > maxBoxBytes) {
      reply(ws, { v: 1, op: "error", error: "invalid-box", circle: circle });
      return;
    }
    const frame = { v: 1, op: "deliver", circle: circle, box: box };
    if (typeof msg.id === "string" && msg.id.length <= 128) frame.id = msg.id;
    if (typeof msg.ts === "number" && Number.isFinite(msg.ts)) frame.ts = msg.ts;
    const members = circles.get(circle) || new Set();
    for (const peer of members) {
      if (peer !== ws && peer.readyState === 1) peer.send(JSON.stringify(frame));
    }
  }

  function onMessage(ws, msg) {
    if (!msg || msg.v !== 1 || typeof msg.op !== "string") {
      reply(ws, { v: 1, op: "error", error: "invalid-frame" });
      return;
    }
    if (msg.op === "join") return join(ws, msg);
    if (msg.op === "send") return deliver(ws, msg);
    if (msg.op === "ping") return reply(ws, { v: 1, op: "pong" });
    reply(ws, { v: 1, op: "error", error: "unknown-op" });
  }

  function stats() {
    let sockets = 0;
    for (const set of circles.values()) sockets += set.size;
    return { circles: circles.size, sockets: sockets };
  }

  return { isTalkPath, onMessage, leave, stats };
}
