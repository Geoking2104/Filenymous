import { describe, expect, it } from "vitest";
import { FINGERPRINT_WORDS, formatFingerprint, shareFingerprint } from "./fingerprint";
import { isSensitiveName, sensitiveNames } from "./sensitive";
import { FLAG_DEFAULTS, flag, parseFlag } from "../flags";

describe("share fingerprint", () => {
  it("uses 256 unique words", () => {
    expect(FINGERPRINT_WORDS).toHaveLength(256);
    expect(new Set(FINGERPRINT_WORDS).size).toBe(256);
  });

  it("is deterministic and the same on both sides", async () => {
    const a = await shareFingerprint("123-456-ABC", "AAAAAAAAAAAAAAAAAAAAAA");
    const b = await shareFingerprint("123-456-ABC", "AAAAAAAAAAAAAAAAAAAAAA");
    expect(a).toEqual(b);
    expect(a.words).toHaveLength(4);
    expect(a.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(formatFingerprint(a)).toBe(`${a.words.join(" ")} · ${a.code}`);
  });

  it("changes with the secret, the code and the expiry", async () => {
    const base = await shareFingerprint("123-456-ABC", "AAAAAAAAAAAAAAAAAAAAAA");
    expect(await shareFingerprint("123-456-ABC", "AAAAAAAAAAAAAAAAAAAAAB")).not.toEqual(base);
    expect(await shareFingerprint("123-456-ABD", "AAAAAAAAAAAAAAAAAAAAAA")).not.toEqual(base);
    expect(await shareFingerprint("123-456-ABC", "AAAAAAAAAAAAAAAAAAAAAA", 1_800_000_000)).not.toEqual(base);
  });

  it("matches the documented construction (frozen vector)", async () => {
    const input = "filenymous-fingerprint-v1|000-000-AAA|secret";
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)));
    const f = await shareFingerprint("000-000-AAA", "secret");
    expect(f.code.replace("-", "")).toBe(Array.from(d.subarray(0, 4), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase());
    expect(f.words).toEqual(Array.from(d.subarray(4, 8), (b) => FINGERPRINT_WORDS[b]));
  });
});

describe("sensitive file names", () => {
  it.each(["passport.pdf", "Passeport_scan.jpg", "IBAN.pdf", "rib-2026.pdf", "mots_de_passe.txt", "passwords.kdbx", "secret-plan.docx", "carte-vitale.png", "fiche_de_paie_mars.pdf", "id_ed25519", "server.pem", ".env"])(
    "flags %s",
    (name) => expect(isSensitiveName(name)).toBe(true),
  );
  it.each(["photo.jpg", "rapport-annuel.pdf", "vacances.mov", "tribune.docx", "passage.txt"])("does not flag %s", (name) => expect(isSensitiveName(name)).toBe(false));
  it("returns only the matching names", () => {
    expect(sensitiveNames(["a.jpg", "IBAN.pdf"])).toEqual(["IBAN.pdf"]);
  });
});

describe("feature flags", () => {
  it("defaults: async relay off, receipt on", () => {
    expect(FLAG_DEFAULTS.ASYNC_RELAY_ENABLED).toBe(false);
    expect(FLAG_DEFAULTS.RECEIPT_ENABLED).toBe(true);
    expect(flag("ASYNC_RELAY_ENABLED")).toBe(false);
    expect(flag("RECEIPT_ENABLED")).toBe(true);
  });
  it("parses on/off", () => {
    expect(parseFlag("on", false)).toBe(true);
    expect(parseFlag("OFF", true)).toBe(false);
    expect(parseFlag("maybe", true)).toBe(true);
    expect(parseFlag(undefined, false)).toBe(false);
  });
});
