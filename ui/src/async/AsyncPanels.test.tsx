import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const calls: string[] = [];
let openImpl: (pw?: string) => Promise<unknown> = async () => manifest;
const manifest = { v: 1, integrity: "sha256-chain-v1", chunkSize: 65536, files: [{ name: "contrat.pdf", size: 10, mime: "application/pdf", hash: "a".repeat(64), first: 0, chunks: 1 }], totalSize: 10, createdAt: "2026-12-07T00:00:00.000Z", message: "Bonjour" };
vi.mock("./core", async (orig) => {
  const real = await orig<typeof import("./core")>();
  return {
    ...real,
    AsyncDownload: class {
      remaining: number | null = null;
      constructor(readonly link: unknown) {}
      async load() {
        calls.push("load");
        return { state: "ready", chunkCount: 1, expiresAt: Date.now() + 3_600_000, maxDownloads: 1, remaining: 1, pw: { salt: "x".repeat(22), iter: 310000 } };
      }
      async open(pw?: string) {
        calls.push(`open:${pw}`);
        return openImpl(pw);
      }
      async download() {
        calls.push("download");
        return { manifest, hashes: ["a".repeat(64)], receipt: undefined, deleted: true };
      }
    },
  };
});
vi.mock("../p2p/sink", async (orig) => ({ ...(await orig<object>()), chooseSink: async () => ({ open: async () => {}, write: async () => {}, close: async () => {}, abort: async () => {} }) }));

const { AsyncOption, AsyncReceivePanel, DEFAULT_ASYNC_CHOICE } = await import("./AsyncPanels");
const { AsyncError } = await import("./core");

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
async function mount(el: JSX.Element) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(el));
}
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

beforeEach(async () => {
  calls.length = 0;
  openImpl = async () => manifest;
  await i18n.changeLanguage("fr");
});
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  root = null;
});

describe("AsyncOption", () => {
  it("is off by default, shows TTL and download choices once enabled", async () => {
    let v = DEFAULT_ASYNC_CHOICE;
    function Wrapper() {
      const [val, setVal] = useState(DEFAULT_ASYNC_CHOICE);
      return <AsyncOption value={val} onChange={(n) => { v = n; setVal(n); }} totalBytes={1000} stream={false} />;
    }
    await mount(<Wrapper />);
    expect((q("async-toggle") as HTMLInputElement).checked).toBe(false);
    expect(q("async-ttl-86400")).toBeNull();
    expect(q("async-option")!.textContent).toContain("Disponible hors ligne");
    await act(async () => q("async-toggle")!.click());
    expect(v.enabled).toBe(true);
    await flush();
    expect(q("async-ttl-86400")!.getAttribute("aria-checked")).toBe("true");
    await act(async () => q("async-dl-0")!.click());
    expect(v.maxDownloads).toBe(0);
    await act(async () => q("async-ttl-604800")!.click());
    expect(v.ttl).toBe(604800);
  });

  it("is disabled with streaming and above the size cap", async () => {
    await mount(<AsyncOption value={{ ...DEFAULT_ASYNC_CHOICE, enabled: true }} onChange={() => {}} totalBytes={1000} stream />);
    expect((q("async-toggle") as HTMLInputElement).disabled).toBe(true);
    expect(q("async-stream-conflict")).not.toBeNull();
    await act(async () => root!.render(<AsyncOption value={{ ...DEFAULT_ASYNC_CHOICE, enabled: true }} onChange={() => {}} totalBytes={3 * 1024 ** 3} stream={false} />));
    expect(q("async-too-large")!.textContent).toMatch(/Trop volumineux/);
  });
});

describe("AsyncReceivePanel", () => {
  const HASH = `#async:${"A".repeat(22)}/${"b".repeat(22)}`;

  it("shows badge, explainer, countdown, password; wrong password keeps the form with attempts left", async () => {
    openImpl = async () => { throw new AsyncError("denied", 4); };
    await mount(<AsyncReceivePanel hash={HASH} />);
    await flush();
    expect(q("async-badge")!.textContent).toContain("Disponible hors ligne");
    expect(q("async-receive-lead")!.textContent).toContain("données chiffrées");
    expect(q("async-rx-expiry")).not.toBeNull();
    expect(q("async-rx-remaining")!.textContent).toContain("Téléchargements restants : 1");
    expect((q("async-open") as HTMLButtonElement).disabled).toBe(true);
    const pw = q("async-password") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(pw, "mauvais");
      pw.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => q("async-open")!.click());
    await flush();
    expect(calls).toContain("open:mauvais");
    expect(q("async-rx-error")!.textContent).toContain("Essais restants : 4");
    expect(q("async-receive-panel")!.dataset.stage).toBe("ready");
  });

  it("right password → file list + message → save → verified, deleted after last download", async () => {
    await mount(<AsyncReceivePanel hash={HASH} />);
    await flush();
    const pw = q("async-password") as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(pw, "bon");
      pw.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => q("async-open")!.click());
    await flush();
    expect(q("async-rx-files")!.textContent).toContain("contrat.pdf");
    expect(q("async-message")!.textContent).toContain("Bonjour");
    await act(async () => q("async-save")!.click());
    await flush();
    expect(calls).toContain("download");
    expect(q("async-rx-done")).not.toBeNull();
    expect(q("async-integrity-ok")!.textContent).toContain("Intégrité vérifiée");
    expect(q("async-deleted-after")).not.toBeNull();
  });

  it("malformed link → clear error, no network call", async () => {
    await mount(<AsyncReceivePanel hash="#async:nope" />);
    await flush();
    expect(q("async-rx-error")!.textContent).toContain("n'existe plus");
    expect(calls).toHaveLength(0);
  });

  it("English copy exists", async () => {
    await i18n.changeLanguage("en");
    await mount(<AsyncReceivePanel hash={HASH} />);
    await flush();
    expect(q("async-badge")!.textContent).toContain("Available offline");
  });
});

describe("flag", () => {
  it("ASYNC_RELAY_ENABLED is off by default", async () => {
    const { flag } = await import("../flags");
    expect(flag("ASYNC_RELAY_ENABLED")).toBe(false);
  });
});
