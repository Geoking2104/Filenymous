import { describe, expect, it } from "vitest";
import { WallHost } from "../host";
import { createWall } from "../link";
import { parseWallMessage, type WallMessage } from "../model";
import { cleanMember, cleanPost, type Post } from "../feed";
import { cleanMeta } from "../model";
import { SCOPE_DEFAULT, SCOPE_FULL } from "../collab";
import { HumanOnlyLedger, agentContext } from "./humanOnly";
import { CardBoard, cleanCard, parseCardMessage } from "./cards";
import { shownActivity, parseActivityMessage, ACTIVITY_STALE_MS } from "./activity";
import { ChainRouter, HeuristicRouter, SemanticRouter, looksLikeFollowUp, routeHeuristic, type RouteInput } from "./routing";
import { agentTitle, cleanIdentity } from "./identity";
import { AGENT_CATALOG, mcpCommand, mcpConfig } from "./catalog";

// ---------------------------------------------------------------- pure logic

describe("agent ownership", () => {
  it("formats « Claude · Geoffroy's agent » in both languages", () => {
    const m = { name: "Bot", agent: true, model: "Claude", owner: "Geoffroy" };
    expect(agentTitle(m, "en")).toBe("Claude · Geoffroy's agent");
    expect(agentTitle(m, "fr")).toBe("Claude · agent de Geoffroy");
    expect(agentTitle({ name: "Bot", agent: true }, "en")).toBe("Bot");
    expect(agentTitle({ name: "Bot", agent: true, model: "GPT" }, "en")).toBe("GPT");
    expect(agentTitle({ name: "Alice", agent: false, owner: "x" }, "en")).toBe("Alice");
  });

  it("cleans identity fields and drops unknown roles", () => {
    expect(cleanIdentity({ model: " Claude\u202e  3 ", owner: "G\u0000eoffroy", role: "hacker" })).toEqual({ model: "Claude 3", owner: "G eoffroy" });
    expect(cleanIdentity({ owner: "x".repeat(80), role: "research", ownerConfirmed: true })).toEqual({ owner: "x".repeat(32), ownerConfirmed: true, role: "research" });
  });

  it("members keep identity only for agents; the profile carries it only for agents", () => {
    expect(cleanMember({ label: "peer:1", name: "A", agent: false, model: "Claude", owner: "G" })).not.toHaveProperty("model");
    expect(cleanMember({ label: "peer:1", name: "A", agent: true, model: "Claude", owner: "G", ownerConfirmed: true })).toMatchObject({ model: "Claude", owner: "G", ownerConfirmed: true });
    const p = parseWallMessage({ t: "profile", name: "A", agent: true, media: false, model: "Claude", owner: "G", ownerConfirmed: true }) as Record<string, unknown>;
    expect(p).toMatchObject({ model: "Claude", owner: "G" });
    expect(p).not.toHaveProperty("ownerConfirmed");
    expect(parseWallMessage({ t: "profile", name: "A", agent: false, media: false, model: "Claude" })).not.toHaveProperty("model");
  });
});

describe("human-only ledger", () => {
  it("tags only what is created or edited while on, for good", () => {
    const l = new HumanOnlyLedger();
    expect(l.touch("a")).toBe(false);
    l.set(true, 1);
    expect(l.snapshot).toEqual({ on: true, since: 1 });
    expect(l.agentMay("a")).toBe(false); // nothing goes to agents while on
    expect(l.touch("b")).toBe(true);
    l.set(false);
    expect(l.touch("b")).toBe(true); // still private after the mode ends
    expect(l.agentMay("a")).toBe(true);
    expect(l.agentMay("b")).toBe(false);
    expect(l.set(false)).toBe(false);
  });

  it("agentContext drops tagged entries and everything while active", () => {
    const posts = [{ id: "1" }, { id: "2", ho: true }, { id: "3" }];
    expect(agentContext(posts, { active: false }).map((p) => p.id)).toEqual(["1", "3"]);
    expect(agentContext(posts, { active: false, isPrivate: (id) => id === "3" }).map((p) => p.id)).toEqual(["1"]);
    expect(agentContext(posts, { active: true })).toEqual([]);
  });

  it("posts keep the ho and routed markers on the wire", () => {
    const p = cleanPost({ id: "m-abc", kind: "msg", by: "host", at: 1, text: "hi", reactions: {}, ho: true, routed: true }, cleanMeta)!;
    expect(p.ho).toBe(true);
    expect(p.routed).toBe(true);
  });
});

describe("interactive cards", () => {
  let n = 0;
  const board = () => new CardBoard(() => "c-" + String(++n).padStart(16, "0"));

  it("agents can create cards but never decide, vote, edit or close", () => {
    const b = board();
    const c = b.create("peer:2", "action", "Send the invoice", "to client@example.com");
    if (typeof c === "string") throw new Error(c);
    for (const act of ["approve", "reject", "vote", "edit", "close"] as const) expect(b.act("peer:2", false, c.id, act, { option: 0, text: "x" })).toBe("agent-forbidden");
    const ok = b.act("host", true, c.id, "approve");
    expect(typeof ok !== "string" && ok.status).toBe("approved");
    expect(b.act("peer:1", true, c.id, "reject")).toBe("closed");
  });

  it("vote cards: single choice per human, toggling, closing", () => {
    const b = board();
    const c = b.create("peer:2", "vote", "Which plan?", "", ["A", "B", "C"]);
    if (typeof c === "string") throw new Error(c);
    b.act("host", true, c.id, "vote", { option: 0 });
    b.act("peer:1", true, c.id, "vote", { option: 0 });
    let r = b.act("host", true, c.id, "vote", { option: 2 });
    if (typeof r === "string") throw new Error(r);
    expect(r.votes).toEqual([["peer:1"], [], ["host"]]);
    r = b.act("host", true, c.id, "vote", { option: 2 }) as typeof r;
    expect(r.votes).toEqual([["peer:1"], [], []]);
    expect(b.act("host", true, c.id, "approve")).toBe("bad-request");
    expect(b.act("host", true, c.id, "vote", { option: 9 })).toBe("bad-request");
    const closed = b.act("peer:1", true, c.id, "close");
    expect(typeof closed !== "string" && closed.status).toBe("closed");
  });

  it("result cards can be edited by humans before acceptance", () => {
    const b = board();
    const c = b.create("peer:2", "result", "Summary", "draft");
    if (typeof c === "string") throw new Error(c);
    const e = b.act("peer:1", true, c.id, "edit", { text: "fixed draft" });
    expect(typeof e !== "string" && [e.body, e.editedBy]).toEqual(["fixed draft", "peer:1"]);
    expect(b.act("peer:1", true, c.id, "edit", { text: "  " })).toBe("empty");
    const proposal = b.create("peer:2", "proposal", "Idea", "");
    if (typeof proposal === "string") throw new Error(proposal);
    expect(b.act("peer:1", true, proposal.id, "edit", { text: "nope" })).toBe("bad-request");
  });

  it("parses and validates card messages", () => {
    expect(parseCardMessage({ t: "card-new", kind: "vote", title: "Q", options: ["a"] })).toBeNull();
    expect(parseCardMessage({ t: "card-new", kind: "proposal", title: "Q", options: ["a", "b"] })).toBeNull();
    expect(parseCardMessage({ t: "card-new", kind: "nope", title: "Q" })).toBeNull();
    expect(parseCardMessage({ t: "card-new", kind: "action", title: " Deploy ", body: "prod" })).toEqual({ t: "card-new", kind: "action", title: "Deploy", body: "prod" });
    expect(parseCardMessage({ t: "card-act", id: "c-0123456789abcdef", act: "explode" })).toBeNull();
    expect(cleanCard({ id: "c-0123456789abcdef", kind: "vote", by: "host", at: 1, v: 1, title: "Q", body: "", status: "open", options: ["a", "b"], votes: [[], ["peer:1"]] })).toMatchObject({ votes: [[], ["peer:1"]] });
    expect(cleanCard({ id: "c-0123456789abcdef", kind: "vote", by: "host", at: 1, v: 1, title: "Q", body: "", status: "open", options: ["a", "b"], votes: [[]] })).toBeNull();
  });
});

describe("agent activity", () => {
  const card = { id: "c-0000000000000001", kind: "action" as const, by: "peer:2", at: 1, title: "x", body: "", status: "open" as const, v: 1 };
  it("open cards show awaiting approval; stale reports fall back to idle", () => {
    const m = { label: "peer:2", agent: true, activity: "working" as const, activityAt: 1000 };
    expect(shownActivity(m, [card], 1000)).toEqual({ state: "awaiting-approval" });
    expect(shownActivity(m, [], 1000 + 5)).toEqual({ state: "working" });
    expect(shownActivity(m, [], 1000 + ACTIVITY_STALE_MS + 1)).toEqual({ state: "idle" });
    expect(shownActivity({ label: "peer:1", agent: false }, [], 0)).toBeNull();
  });
  it("parses activity messages", () => {
    expect(parseActivityMessage({ t: "activity", state: "thinking", note: " planning\u0000 " })).toEqual({ t: "activity", state: "thinking", note: "planning" });
    expect(parseActivityMessage({ t: "activity", state: "sleeping" })).toBeNull();
  });
});

describe("local routing", () => {
  const agents = [
    { label: "peer:2", name: "Claude", model: "Claude", role: "research" as const },
    { label: "peer:3", name: "Dev bot", model: "GPT", role: "development" as const },
  ];
  const base = (over: Partial<RouteInput> = {}): RouteInput => ({
    text: "and for 2027?",
    self: "host",
    posts: [
      { id: "m-1", by: "host", at: 1000, text: "@Claude market size in 2026?", mentions: ["peer:2"] },
      { id: "m-2", by: "peer:2", at: 2000, text: "About 4 bn€.", mentions: ["host"] },
    ],
    agents,
    humanOnly: false,
    now: 3000,
    ...over,
  });

  it("detects follow-up cues in French and English", () => {
    for (const t of ["and for 2027?", "Et pour 2027 ?", "peux-tu détailler", "why?", "ok, plus court"]) expect(looksLikeFollowUp(t)).toBe(true);
    expect(looksLikeFollowUp("Let's meet tomorrow at the office to review the whole budget together with finance.")).toBe(false);
  });

  it("routes an implicit follow-up to the agent that just answered", () => {
    expect(routeHeuristic(base())).toEqual({ to: "peer:2", reason: "follow-up", confidence: 0.8 });
  });

  it("never routes in human-only mode, nor on an explicit mention", () => {
    expect(routeHeuristic(base({ humanOnly: true }))).toBeNull();
    expect(routeHeuristic(base({ text: "@Claude and for 2027?" }))).toBeNull();
  });

  it("a reply to an agent's post goes to that agent; to a human's post, nowhere", () => {
    expect(routeHeuristic(base({ text: "Long unrelated sentence about the weather in Paris today, nothing else.", replyTo: "m-2" }))).toMatchObject({ to: "peer:2", reason: "reply" });
    expect(routeHeuristic(base({ replyTo: "m-1" }))).toBeNull();
  });

  it("addressing by name and role keywords", () => {
    expect(routeHeuristic(base({ text: "Dev bot, run the tests", posts: [] }))).toMatchObject({ to: "peer:3", reason: "name" });
    expect(routeHeuristic(base({ text: "Who can fix the failing build in the payment code", posts: [] }))).toMatchObject({ to: "peer:3", reason: "role" });
  });

  it("ignores human-only posts when looking for the last speaker", () => {
    const posts = [...base().posts, { id: "m-3", by: "peer:3", at: 2500, text: "private?", ho: true }];
    expect(routeHeuristic(base({ posts }))).toMatchObject({ to: "peer:2" });
  });

  it("no follow-up after the window or when a human spoke last", () => {
    expect(routeHeuristic(base({ now: 2000 + 11 * 60_000 }))).toBeNull();
    const posts = [...base().posts, { id: "m-4", by: "peer:1", at: 2500, text: "nice" }];
    expect(routeHeuristic(base({ posts }))).toBeNull();
  });

  it("the optional local model is a fallback behind the same interface", async () => {
    const ranker = { scores: async (_q: string, docs: readonly { id: string }[]) => docs.map((d) => (d.id === "peer:3" ? 0.7 : 0.2)) };
    const chain = new ChainRouter([new HeuristicRouter(), new SemanticRouter(ranker)]);
    expect(await chain.route(base({ text: "The deployment pipeline looks weird", posts: [] }))).toMatchObject({ to: "peer:3", reason: "semantic" });
    const flat = new SemanticRouter({ scores: async (_q: string, d: readonly unknown[]) => d.map(() => 0.5) });
    expect(await flat.route(base({ text: "hm", posts: [] }))).toBeNull();
    expect(await new SemanticRouter({ scores: async () => null }).route(base())).toBeNull();
  });
});

describe("agent catalog", () => {
  it("has the three specialisations and builds MCP commands without leaking a real link", () => {
    expect(AGENT_CATALOG.map((e) => e.id)).toEqual(["research", "development", "documents"]);
    const cmd = mcpCommand(AGENT_CATALOG[0]!, "<link>", "en", "Geoffroy");
    expect(cmd).toContain("--role research");
    expect(cmd).toContain('--owner "Geoffroy"');
    expect(JSON.parse(mcpConfig(AGENT_CATALOG[1]!, "<link>", "fr")).mcpServers["sharewall-development"].args).toContain("--role");
  });
});

// ------------------------------------------------------- host integration

type FakePeer = Record<string, unknown> & { sent: WallMessage[] };
const FEATS = { cards: true, humanOnly: true, activity: true, routing: true };

async function makeHost(opts: ConstructorParameters<typeof WallHost>[2] = {}) {
  const params = await createWall({ ttl: "h1", password: false, burn: false, hostLeave: true });
  const host = new WallHost(params, () => undefined, { name: "H", allowAgents: true, agentFeatures: FEATS, ...opts });
  const h = host as unknown as {
    peers: Map<string, FakePeer>;
    admit(id: string, p: FakePeer, m: WallMessage): void;
    onPeerMessage(id: string, p: FakePeer, m: WallMessage): Promise<void>;
  };
  let n = 0;
  const join = (name: string, agent: boolean, extra: Record<string, unknown> = {}, feat = 5) => {
    const id = "id" + ++n;
    const sent: WallMessage[] = [];
    const peer: FakePeer = {
      sent,
      pc: { close() {} },
      pendingIce: [],
      uploads: new Map(),
      out: Promise.resolve(),
      lastTyping: 0,
      down: new Map(),
      feat: 1,
      seen: new Set(),
      label: "peer:" + n,
      channel: { readyState: "open", send() {}, bufferedAmount: 0, bufferedAmountLowThreshold: 0, addEventListener() {}, removeEventListener() {} },
      pipe: { sealControl: async (m: WallMessage) => (sent.push(m), new ArrayBuffer(0)), sealData: async () => new ArrayBuffer(0) },
    };
    h.peers.set(id, peer);
    h.admit(id, peer, parseWallMessage({ t: "profile", name, agent, media: false, feat, ...extra })!);
    const send = (m: unknown) => h.onPeerMessage(id, peer, parseWallMessage(m)!);
    return { id, peer, sent, label: peer.label as string, send };
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  return { host, join, flush };
}

const texts = (sent: WallMessage[]) => sent.filter((m) => m.t === "post").map((m) => (m as { post: Post }).post.text ?? (m as { post: Post }).post.item?.name);

describe("WallHost: human-only mode", () => {
  it("agents receive nothing while it is on, and never what was said during it", async () => {
    const { host, join, flush } = await makeHost();
    const bot = join("Bot", true);
    host.approveAgent(bot.label, { ...SCOPE_FULL });
    const human = join("Alice", false);
    await flush();
    host.say("before");
    await flush();
    expect(host.setHumanOnly(true)).toBe(true);
    await flush();
    const mark = bot.sent.length;
    host.say("salary of Bob is 90k");
    await human.send({ t: "say", text: "@Bot do not read this" });
    host.addText("password=hunter2", "secret note");
    host.createNote("HR", "private note");
    host.addTask("task", "fire someone", null);
    host.createCard("proposal", "private proposal", "");
    await flush();
    // Only the content-free notice reached the agent.
    expect(bot.sent.slice(mark - 1).map((m) => m.t)).toEqual(["human-only"]);
    expect(human.sent.some((m) => m.t === "post" && (m as { post: Post }).post.ho === true)).toBe(true);
    expect(host.state.posts.filter((p) => p.ho).length).toBe(3);
    // The agent can't talk, search, fetch or act meanwhile.
    await bot.send({ t: "say", text: "hello?" });
    await bot.send({ t: "search", rid: 1, q: "salary" });
    await flush();
    expect(host.state.posts.some((p) => p.text === "hello?")).toBe(false);
    expect(bot.sent.some((m) => m.t === "notice" && m.code === "human-only")).toBe(true);
    expect(bot.sent.some((m) => m.t === "search-fail")).toBe(true);
    // After: new public posts flow again, private ones never do (live, replay, search, packs, get).
    host.setHumanOnly(false);
    host.say("after");
    await flush();
    const seen = texts(bot.sent);
    expect(seen).toContain("before");
    expect(seen).toContain("after");
    for (const p of ["salary of Bob is 90k", "@Bot do not read this", "secret note"]) expect(seen).not.toContain(p);
    expect(bot.sent.some((m) => m.t === "snote")).toBe(false);
    expect(bot.sent.some((m) => m.t === "task")).toBe(false);
    expect(bot.sent.some((m) => m.t === "card")).toBe(false);
    await bot.send({ t: "search", rid: 2, q: "salary password hunter2 private" });
    await flush();
    const res = bot.sent.find((m) => m.t === "search-res" && m.rid === 2) as { hits: Array<{ id: string }> } | undefined;
    const privateIds = new Set(host.state.posts.filter((p) => p.ho).map((p) => p.id));
    expect(res?.hits.some((x) => privateIds.has(x.id))).toBe(false);
    const secret = host.state.posts.find((p) => p.item?.name === "secret note")!;
    host.shareWithAgent(bot.label, secret.id, true);
    expect(host.state.packs[bot.label] ?? []).not.toContain(secret.id);
    await bot.send({ t: "get", rid: 3, id: secret.id });
    await flush();
    expect(bot.sent.some((m) => m.t === "get-begin" && m.rid === 3)).toBe(false);
  });

  it("an agent that joins later never gets the human-only history", async () => {
    const { host, join, flush } = await makeHost();
    host.setHumanOnly(true);
    host.say("between humans");
    host.setHumanOnly(false);
    host.say("public");
    const bot = join("Bot", true);
    host.approveAgent(bot.label, { ...SCOPE_DEFAULT });
    await flush();
    expect(texts(bot.sent)).toEqual(["public"]);
  });

  it("notes edited during the mode are withdrawn from agents for good", async () => {
    const { host, join, flush } = await makeHost();
    host.createNote("Plan", "v1");
    const bot = join("Bot", true);
    host.approveAgent(bot.label, { ...SCOPE_FULL });
    await flush();
    expect(bot.sent.some((m) => m.t === "snote")).toBe(true);
    const note = host.state.notes[0]!;
    host.setHumanOnly(true);
    host.editNote(note.id, note.v, { text: "v2 with private numbers" });
    host.setHumanOnly(false);
    await flush();
    expect(bot.sent.some((m) => m.t === "snote-gone" && m.id === note.id)).toBe(true);
    expect(bot.sent.some((m) => m.t === "snote" && (m as { note: { text: string } }).note.text.includes("private"))).toBe(false);
  });

  it("is off unless the feature is enabled, and a host that is an agent cannot use it", async () => {
    expect((await makeHost({ agentFeatures: {} })).host.setHumanOnly(true)).toBe(false);
    expect((await makeHost({ agent: true })).host.setHumanOnly(true)).toBe(false);
  });
});

describe("WallHost: cards, ownership, activity, routing", () => {
  it("an agent proposes, only a human decides, and the agent learns the decision", async () => {
    const { host, join, flush } = await makeHost();
    const bot = join("Bot", true);
    host.approveAgent(bot.label, { ...SCOPE_DEFAULT });
    const human = join("Alice", false);
    await flush();
    await bot.send({ t: "card-new", kind: "action", title: "Delete the old branch", body: "git push --delete old" });
    await flush();
    const card = host.state.cards[0]!;
    expect(card).toMatchObject({ by: bot.label, status: "open" });
    await bot.send({ t: "card-act", id: card.id, act: "approve" });
    await flush();
    expect(host.state.cards[0]!.status).toBe("open");
    expect(bot.sent.some((m) => m.t === "notice" && m.code === "card-agent-forbidden")).toBe(true);
    await human.send({ t: "card-act", id: card.id, act: "approve" });
    await flush();
    expect(host.state.cards[0]).toMatchObject({ status: "approved", decidedBy: human.label });
    expect(bot.sent.some((m) => m.t === "card" && (m as { card: { status: string } }).card.status === "approved")).toBe(true);
  });

  it("cards are refused when the feature is off; old peers never receive them", async () => {
    const off = await makeHost({ agentFeatures: {} });
    const bot = off.join("Bot", true);
    off.host.approveAgent(bot.label, { ...SCOPE_DEFAULT });
    await bot.send({ t: "card-new", kind: "proposal", title: "x" });
    await off.flush();
    expect(off.host.state.cards).toEqual([]);
    const on = await makeHost();
    const old = on.join("Old", false, {}, 4);
    on.host.createCard("proposal", "x", "");
    await on.flush();
    expect(old.sent.some((m) => m.t === "card")).toBe(false);
  });

  it("keeps the declared identity and lets the host confirm the owner", async () => {
    const { host, join, flush } = await makeHost();
    const bot = join("Bot", true, { model: "Claude", owner: "Mallory", role: "research" });
    expect(host.state.pendingAgents[0]).toMatchObject({ model: "Claude", owner: "Mallory", role: "research" });
    host.approveAgent(bot.label, { ...SCOPE_DEFAULT }, "Geoffroy");
    await flush();
    expect(host.state.members.find((m) => m.label === bot.label)).toMatchObject({ model: "Claude", owner: "Geoffroy", ownerConfirmed: true, role: "research" });
    const bot2 = join("Bot2", true, { model: "GPT", owner: "Alice" });
    host.approveAgent(bot2.label, { ...SCOPE_DEFAULT });
    await flush();
    const m2 = host.state.members.find((m) => m.label === bot2.label)!;
    expect(m2.owner).toBe("Alice");
    expect(m2.ownerConfirmed).toBeUndefined();
  });

  it("relays agent activity; humans can't report one", async () => {
    const { host, join, flush } = await makeHost();
    const bot = join("Bot", true);
    host.approveAgent(bot.label, { ...SCOPE_DEFAULT });
    const human = join("Alice", false);
    await bot.send({ t: "activity", state: "thinking", note: "comparing sources" });
    await human.send({ t: "activity", state: "working" });
    await flush();
    expect(host.state.members.find((m) => m.label === bot.label)).toMatchObject({ activity: "thinking", activityNote: "comparing sources" });
    expect(host.state.members.find((m) => m.label === human.label)?.activity).toBeUndefined();
  });

  it("a routed message adds the agent to the mentions (limited view receives it)", async () => {
    const { host, join, flush } = await makeHost();
    const bot = join("Bot", true);
    host.approveAgent(bot.label, { ...SCOPE_DEFAULT, limited: true });
    const human = join("Alice", false);
    await flush();
    await human.send({ t: "say", text: "and for 2027?", to: bot.label });
    await human.send({ t: "say", text: "not for a human target", to: human.label });
    await flush();
    const [routed, other] = host.state.posts;
    expect(routed).toMatchObject({ mentions: [bot.label], routed: true });
    expect(other!.mentions).toBeUndefined();
    expect(texts(bot.sent)).toEqual(["and for 2027?"]);
  });
});
