/**
 * Feature flags (spec §9 "Rollout - Feature flags"): plain build-time
 * constants, no external flag service. Override at build time with
 * VITE_FLAG_<NAME>=on|off (e.g. VITE_FLAG_ASYNC_RELAY_ENABLED=on).
 *
 * - ASYNC_RELAY_ENABLED: Phase 2 async relay (sender may close the tab). OFF
 *   until the relay side, the Redis decisions and the audit are done. Nothing
 *   in the app reads ciphertext from or writes it to the relay while it is off.
 * - RECEIPT_ENABLED: Phase 1 integrity + proof-of-transfer receipt. ON (pure
 *   client side, no server change).
 * - DROPZONE_V2_ENABLED / VAULT_PAIRING_ENABLED: later phases, OFF.
 */
export type FlagName = "ASYNC_RELAY_ENABLED" | "RECEIPT_ENABLED" | "DROPZONE_V2_ENABLED" | "VAULT_PAIRING_ENABLED";

export const FLAG_DEFAULTS: Readonly<Record<FlagName, boolean>> = {
  ASYNC_RELAY_ENABLED: false,
  RECEIPT_ENABLED: true,
  DROPZONE_V2_ENABLED: false,
  VAULT_PAIRING_ENABLED: false,
};

function envValue(name: FlagName): string | undefined {
  try {
    const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    return env?.[`VITE_FLAG_${name}`];
  } catch {
    return undefined;
  }
}

/** Parses on/off/true/false/1/0; anything else keeps the default. */
export function parseFlag(value: string | undefined, fallback: boolean): boolean {
  const v = String(value ?? "").trim().toLowerCase();
  if (["on", "true", "1", "yes"].includes(v)) return true;
  if (["off", "false", "0", "no"].includes(v)) return false;
  return fallback;
}

/** Dev server only (e2e tests): window.__FILENYMOUS_FLAGS__ = { NAME: true }. Stripped from production builds. */
function devOverride(name: FlagName): boolean | undefined {
  try {
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    if (!env?.DEV) return undefined;
    const v = (globalThis as { __FILENYMOUS_FLAGS__?: Partial<Record<FlagName, boolean>> }).__FILENYMOUS_FLAGS__?.[name];
    return typeof v === "boolean" ? v : undefined;
  } catch {
    return undefined;
  }
}

export function flag(name: FlagName): boolean {
  return devOverride(name) ?? parseFlag(envValue(name), FLAG_DEFAULTS[name]);
}
