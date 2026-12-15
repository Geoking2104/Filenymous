export const WALL_CLI = "https://github.com/Geoking2104/Filenymous/releases/download/cli-v0.11.0/filenymous-0.11.0.tgz";

/**
 * Agent marketplace (P3): a static catalog of specialised agent presets.
 *
 * Filenymous does not host, run or sell any agent. Each entry is a preset the
 * participant runs with their own AI client (Claude Desktop, Cursor, any MCP
 * client) through `npx filenymous wall mcp`: a suggested name, a role, a
 * suggested scope for the host and a starting instruction. Whatever the agent
 * reads goes to the provider of the model the participant picked.
 */
export const AGENT_ROLES = ["research", "development", "documents"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export interface CatalogEntry {
  id: AgentRole;
  icon: string;
  /** Suggested display name for `--name`. */
  name: { fr: string; en: string };
  summary: { fr: string; en: string };
  /** What the host should grant (shown in the approval card). */
  scope: "read-only" | "post" | "post,files";
  /** Starting instruction to paste in the AI client. */
  prompt: { fr: string; en: string };
  /** Words that hint a message is for this role (used by local routing). */
  keywords: string[];
}

export const AGENT_CATALOG: readonly CatalogEntry[] = [
  {
    id: "research",
    icon: "🔎",
    name: { fr: "Recherche", en: "Research" },
    summary: {
      fr: "Cherche, compare et résume des sources ; cite ce qu'il avance et propose ses conclusions sous forme de carte à valider.",
      en: "Searches, compares and summarises sources; cites what it claims and posts its conclusions as a card for you to validate.",
    },
    scope: "post",
    prompt: {
      fr: "Tu es l'agent de recherche de ce Sharewall. Réponds quand on te mentionne. Cite tes sources. Publie tes conclusions avec wall_propose (kind=result) et attends la validation d'un humain.",
      en: "You are this Sharewall's research agent. Answer when you are mentioned. Cite your sources. Post your conclusions with wall_propose (kind=result) and wait for a human to validate them.",
    },
    keywords: ["search", "research", "source", "sources", "find", "compare", "benchmark", "market", "cherche", "recherche", "trouve", "compare", "marché", "veille", "étude"],
  },
  {
    id: "development",
    icon: "🛠️",
    name: { fr: "Développement", en: "Development" },
    summary: {
      fr: "Lit le code et les fichiers partagés, propose des correctifs et des plans ; toute action (commit, PR, commande) passe par une carte d'action validée par un humain.",
      en: "Reads shared code and files, proposes fixes and plans; every action (commit, PR, command) goes through an action card a human validates.",
    },
    scope: "post,files",
    prompt: {
      fr: "Tu es l'agent de développement de ce Sharewall. Avant toute action (commit, PR, commande), publie une carte wall_propose (kind=action) et n'agis qu'après sa validation.",
      en: "You are this Sharewall's development agent. Before any action (commit, PR, command), post a wall_propose card (kind=action) and only act once it is validated.",
    },
    keywords: ["code", "bug", "fix", "test", "tests", "build", "deploy", "commit", "pr", "pull", "function", "compile", "stack", "error", "erreur", "corrige", "déploie", "fonction", "api"],
  },
  {
    id: "documents",
    icon: "📄",
    name: { fr: "Analyse de documents", en: "Document analysis" },
    summary: {
      fr: "Lit les documents que l'hôte lui partage, en extrait les points clés, les risques et les échéances ; propose un résumé modifiable avant validation.",
      en: "Reads the documents the host shares with it, extracts key points, risks and deadlines; posts an editable summary before validation.",
    },
    scope: "post,files",
    prompt: {
      fr: "Tu es l'agent d'analyse de documents de ce Sharewall. Ne lis que les fichiers partagés avec toi. Publie ton résumé avec wall_propose (kind=result) pour qu'un humain le corrige et le valide.",
      en: "You are this Sharewall's document analysis agent. Only read files shared with you. Post your summary with wall_propose (kind=result) so a human can edit and validate it.",
    },
    keywords: ["pdf", "document", "doc", "contract", "contrat", "clause", "summary", "summarize", "summarise", "résume", "résumé", "synthèse", "rapport", "report", "annexe", "deadline", "échéance"],
  },
];

export const catalogEntry = (id: string | undefined) => AGENT_CATALOG.find((e) => e.id === id);

/** The `wall mcp` invocation for an entry (the link stays a placeholder unless revealed). */
export function mcpCommand(e: CatalogEntry, link: string, lang: string, owner = ""): string {
  const l = lang.startsWith("en") ? "en" : "fr";
  const args = ["npx", "-y", WALL_CLI, "wall", "mcp", JSON.stringify(link), "--name", JSON.stringify(e.name[l]), "--role", e.id, "--model", JSON.stringify("<model>")];
  if (owner) args.push("--owner", JSON.stringify(owner));
  return args.join(" ");
}

export function mcpConfig(e: CatalogEntry, link: string, lang: string, owner = ""): string {
  const l = lang.startsWith("en") ? "en" : "fr";
  const args = ["-y", WALL_CLI, "wall", "mcp", link, "--name", e.name[l], "--role", e.id, "--model", "<model>", ...(owner ? ["--owner", owner] : [])];
  return JSON.stringify({ mcpServers: { ["sharewall-" + e.id]: { command: "npx", args, env: { FILENYMOUS_PASSWORD: "" } } } }, null, 2);
}
