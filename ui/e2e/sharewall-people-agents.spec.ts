/**
 * E2E: people + agents preview (flags forced on through the dev override).
 * Host + human browser contexts and one CLI agent (JSON Lines) through a local relay.
 * Covers: ownership label + owner confirmation, self-reported activity, an
 * agent's action card that only a human can approve, human-only mode (the agent
 * never receives what was said during it, even after the mode ends), the local
 * routing suggestion and the agent catalog. With AGENT_SHOTS=<dir>, also saves
 * screenshots there.
 */
import { test, expect, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { createWall, here, join, msg, newPage, say, startRelay, type Relay } from "./wall-helpers";

const CLI = resolve(here, "../../cli/dist/filenymous.js");
const SHOTS = process.env.AGENT_SHOTS;
const FLAGS = {
  AGENT_OWNERSHIP_ENABLED: true,
  AGENT_CARDS_ENABLED: true,
  HUMAN_ONLY_MODE_ENABLED: true,
  AGENT_ACTIVITY_ENABLED: true,
  AGENT_ROUTING_ENABLED: true,
  AGENT_MARKETPLACE_ENABLED: true,
};
type Line = Record<string, unknown> & { event?: string };

let relay: Relay;
const procs = new Set<ChildProcess>();
test.describe.configure({ mode: "serial" });
test.skip(!existsSync(CLI), "build the CLI first (cd cli && npm run build)");
test.beforeAll(async () => (relay = await startRelay()));
test.afterAll(() => {
  for (const p of procs) p.kill("SIGKILL");
  relay?.proc.kill();
});

async function open(browser: import("@playwright/test").Browser) {
  const c = await newPage(browser, relay.url, { viewport: { width: 1440, height: 900 } });
  await c.page.addInitScript((f) => ((window as unknown as { __FILENYMOUS_FLAGS__: unknown }).__FILENYMOUS_FLAGS__ = f), FLAGS);
  c.page.on("dialog", (d) => void d.accept());
  return c.page;
}
const shot = async (p: Page, name: string) => {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await p.screenshot({ path: resolve(SHOTS, name + ".png") });
};

test("people + agents: ownership, activity, cards, human-only, routing, catalog", async ({ browser }) => {
  test.setTimeout(150_000);
  const host = await open(browser);
  const human = await open(browser);
  const { link } = await createWall(host, { agents: true });
  await join(human, link);

  const proc = spawn(process.execPath, [CLI, "wall", "join", link, "--name", "Chercheur", "--model", "Claude", "--owner", "Geoffroy", "--role", "research", "--signal", relay.url, "--app-url", "http://localhost:5173/", "--quiet"], { stdio: ["pipe", "pipe", "pipe"] });
  procs.add(proc);
  const lines: Line[] = [];
  let buf = "";
  proc.stdout!.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      try {
        lines.push(JSON.parse(buf.slice(0, i)));
      } catch {
        /* ignore */
      }
      buf = buf.slice(i + 1);
    }
  });
  const send = (o: Record<string, unknown>) => proc.stdin!.write(JSON.stringify(o) + "\n");
  const wait = async (pred: (l: Line) => boolean, ms = 20_000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const x = lines.find(pred);
      if (x) return x;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error("agent timeout; lines: " + JSON.stringify(lines).slice(-800));
  };

  // Ownership: the host sees the declared identity and confirms the owner on approval.
  const pending = host.getByTestId("wall-agent-pending");
  await expect(pending).toBeVisible({ timeout: 20_000 });
  await expect(pending).toContainText("Claude · agent de Geoffroy");
  await shot(host, "01-approval-ownership");
  await pending.getByTestId("wall-agent-owner-input").fill("Geoffroy");
  await pending.getByTestId("wall-agent-approve").click();
  await wait((l) => l.event === "ready");
  for (const p of [host, human]) await expect(p.getByTestId("wall-agent-title").first()).toContainText("Claude · agent de Geoffroy");

  // Activity (self-reported).
  send({ cmd: "activity", state: "thinking", note: "lit le plan" });
  await expect(human.getByTestId("wall-agent-activity").first()).toHaveAttribute("data-state", "thinking");
  send({ cmd: "send", text: "Voici une première synthèse en 3 points." });
  await expect(msg(human, "première synthèse")).toBeVisible();
  await shot(human, "02-ownership-activity");

  // Cards: the agent proposes an action; only a human can approve it.
  send({ cmd: "propose", kind: "action", title: "Publier le compte rendu", body: "Je publierai le compte rendu sur le wiki de l'équipe." });
  await human.getByTestId("wall-tab-cards").click();
  const card = human.getByTestId("wall-card").filter({ hasText: "Publier le compte rendu" });
  await expect(card).toHaveAttribute("data-status", "open");
  await shot(human, "03-card-awaiting-approval");
  await card.getByTestId("wall-card-approve").click();
  await expect(card).toHaveAttribute("data-status", "approved");
  send({ cmd: "cards" });
  await wait((l) => JSON.stringify(l).includes("Publier le compte rendu") && JSON.stringify(l).includes("approved"));
  await shot(human, "04-card-approved");

  // Routing: a follow-up naming the agent gets a local suggestion.
  await human.getByTestId("wall-msg-input").fill("Chercheur, tu peux détailler le point 2 ?");
  await expect(human.getByTestId("wall-route-chip")).toBeVisible();
  await shot(human, "05-routing-suggestion");
  await human.getByTestId("wall-msg-input").press("Enter");
  await wait((l) => l.event === "message" && String(l.text).includes("détailler"));

  // Human-only mode: the agent gets nothing, even after the mode ends.
  await host.getByTestId("wall-tab-members").click();
  await host.getByTestId("wall-human-only-toggle").check();
  await expect(human.getByTestId("wall-human-only-banner")).toBeVisible();
  await say(human, "Entre nous : le budget est serré.");
  await expect(msg(host, "budget est serré")).toBeVisible();
  await shot(human, "06-human-only-banner");
  await host.getByTestId("wall-human-only-toggle").uncheck();
  await expect(human.getByTestId("wall-human-only-banner")).toHaveCount(0);
  await say(human, "Retour à tous, merci.");
  await wait((l) => l.event === "message" && String(l.text).includes("Retour à tous"));
  await human.waitForTimeout(500);
  expect(JSON.stringify(lines)).not.toContain("budget est serré");

  // Catalog of agent presets.
  await human.getByTestId("wall-tab-members").click();
  await human.getByTestId("wall-marketplace-open").click();
  await expect(human.getByTestId("wall-market-item")).toHaveCount(3);
  await human.getByTestId("wall-market-item").first().click();
  await shot(human, "07-agent-catalog");
});
