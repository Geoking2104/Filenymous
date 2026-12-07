/**
 * Share fingerprint (FR-05.1): 4 words + an XXXX-XXXX code that sender and
 * recipient compare out of band before opening a sensitive file.
 *
 * fingerprint = SHA-256("filenymous-fingerprint-v1|" ‖ code ‖ "|" ‖ secret [‖ "|e" ‖ expires])
 *   - bytes 0..3 → XXXX-XXXX (hex, upper case)
 *   - bytes 4..7 → 4 words from a fixed 256-word list
 *
 * Pure WebCrypto (no npm import): this file is bundled as-is by the CLI and
 * the extension. It reveals nothing usable about the secret (one-way, 64 bits
 * shown). What it proves: both sides hold the same link. What it does NOT
 * prove: that the signaling relay cannot read a share opened with the short
 * code alone (the relay knows the code). See docs/TRANSPARENCY.md.
 */

/**
 * 256 unique words picked from the BIP-39 English list (MIT, via @scure/bip39):
 * every 8th word, skipping a few that would read badly in a security prompt.
 * Frozen: changing it changes every fingerprint (bump the v1 label if ever).
 */
export const FINGERPRINT_WORDS: readonly string[] = [
  "abandon", "absurd", "acoustic", "adapt", "advice", "agree", "alert", "alpha", "amount", "animal", "any", "arch", "around", "artist", "athlete", "audit",
  "avoid", "baby", "bamboo", "basic", "before", "bench", "bid", "blade", "blossom", "boil", "borrow", "brand", "bright", "brown", "bulk", "business",
  "cactus", "canal", "capital", "cart", "catch", "celery", "champion", "check", "chimney", "cinnamon", "claw", "climb", "clown", "code", "come", "connect",
  "copy", "country", "craft", "credit", "cross", "cry", "current", "damp", "day", "decorate", "deliver", "deposit", "destroy", "dial", "dilemma", "dish",
  "dizzy", "donate", "dragon", "drink", "dune", "eagle", "ecology", "elbow", "elite", "empower", "energy", "enrich", "equal", "escape", "evolve", "execute",
  "exotic", "extra", "faith", "fantasy", "favorite", "fence", "figure", "finish", "fix", "flip", "foam", "forest", "foster", "fringe", "fun", "gallery",
  "gasp", "genre", "ginger", "glide", "goat", "gown", "gravity", "grow", "gym", "harbor", "health", "help", "hire", "home", "host", "humor",
  "hybrid", "illness", "improve", "indoor", "inject", "insect", "invite", "jacket", "job", "jungle", "key", "kitchen", "lab", "laptop", "lawn", "lecture",
  "length", "library", "link", "loan", "loud", "lunar", "mail", "mango", "marine", "math", "mechanic", "mention", "metal", "minimum", "mix", "monitor",
  "mother", "muffin", "mutual", "narrow", "neither", "news", "noodle", "novel", "object", "october", "old", "open", "orchard", "outdoor", "owner", "pair",
  "parade", "patrol", "pear", "perfect", "piano", "pink", "plastic", "poem", "pool", "poverty", "present", "private", "project", "public", "puppy", "pyramid",
  "quote", "rain", "rare", "reason", "reduce", "relax", "render", "require", "retreat", "ribbon", "ring", "roast", "rose", "rug", "safe", "sample",
  "scale", "scissors", "search", "seek", "series", "shallow", "ship", "shrimp", "sight", "simple", "skate", "sleep", "slot", "snack", "sock", "song",
  "source", "speed", "spirit", "spread", "staff", "steel", "stock", "strong", "submit", "suit", "sure", "swamp", "swing", "tag", "task", "tenant",
  "theme", "three", "tilt", "toast", "tomato", "topic", "toward", "train", "trend", "truck", "tube", "twelve", "umbrella", "unfold", "unlock", "upper",
  "usual", "valve", "velvet", "vessel", "village", "vital", "voyage", "warm", "wealth", "weekend", "wheel", "wild", "winter", "wonder", "wrap", "yellow",
];

export interface ShareFingerprint {
  words: string[];
  code: string;
}

export async function shareFingerprint(code: string, secret: string, expires?: number): Promise<ShareFingerprint> {
  const input = `filenymous-fingerprint-v1|${code}|${secret}${expires ? `|e${expires}` : ""}`;
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input)));
  const hex = Array.from(digest.subarray(0, 4), (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  const words = Array.from(digest.subarray(4, 8), (b) => FINGERPRINT_WORDS[b]!);
  return { words, code: `${hex.slice(0, 4)}-${hex.slice(4)}` };
}

export function formatFingerprint(f: ShareFingerprint): string {
  return `${f.words.join(" ")} · ${f.code}`;
}
