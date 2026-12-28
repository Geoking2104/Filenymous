import { snapshot, replaceDb, type DB } from "@/lib/talk/model";

function bytesToB64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary);
}

function b64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function keyFrom(code: string, salt: Uint8Array) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: 120_000, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function downloadBackup(code: string) {
  if (code.trim().length < 8) throw new Error("short");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFrom(code.trim(), salt);
  const plain = new TextEncoder().encode(JSON.stringify(snapshot()));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plain));
  const payload = JSON.stringify({
    v: 1,
    product: "filenymous-talk",
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    data: bytesToB64(cipher),
  });
  const blob = new Blob([payload], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "filenymous-talk-sauvegarde.json";
  link.click();
  URL.revokeObjectURL(url);
}

export async function restoreBackup(file: File, code: string) {
  if (code.trim().length < 8) throw new Error("short");
  const parsed = JSON.parse(await file.text()) as { v?: number; salt?: string; iv?: string; data?: string };
  if (parsed.v !== 1 || !parsed.salt || !parsed.iv || !parsed.data) {
    throw new Error("not");
  }
  const salt = b64ToBytes(parsed.salt);
  const iv = b64ToBytes(parsed.iv);
  const key = await keyFrom(code.trim(), salt);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      b64ToBytes(parsed.data) as BufferSource,
    );
  } catch {
    throw new Error("bad");
  }
  const db = JSON.parse(new TextDecoder().decode(plain)) as DB;
  if (db?.v !== 1 || !db.profile || !Array.isArray(db.circles)) {
    throw new Error("badfile");
  }
  replaceDb(db);
}
