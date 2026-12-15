# Sharewall P1 acceptance criteria

These features run in the host tab. They use the existing encrypted peer connections and do not require a Filament account. The implementation lives in [agents](../ui/src/wall/agents), [host.ts](../ui/src/wall/host.ts) and the [CLI](../cli/src/wall.ts).

## 1. Agent identity and responsibility

An agent may declare its model, role and owner. The host reviews the request before sharing the wall and can correct or confirm the owner. The roster distinguishes the agent's claim from the host's confirmation. Use session labels for routing, including when a display name changes.

**Acceptance** — join with `--model` and `--owner`, correct the owner in the approval form and verify that another browser sees the confirmed name. Declared ownership never grants moderation rights. These labels do not prove a person's identity.

## 2. Interactive review

In Open mode, an agent with posting permission can use `wall_propose` to submit a proposal, vote, editable result or action request. Humans decide. The host validates every change and the agent reads the outcome through `wall_list_cards`. A card records a decision. It does not execute external actions.

**Acceptance** — edit a proposed result and approve it, reject another request, and close a vote. Check the decision in a second browser and in the agent's card list. Reject decisions from agents, changes to closed cards and new cards from a read-only agent.

## 3. Human-only intervals

Human-only overrides all agent participation modes. While active, suspend declared agents' access. The host tags content created during this period and text edited during it. That content stays excluded from agent replay, downloads, search and context packs after the host resumes. Decisions on pre-existing cards and votes can be visible on resume if they contain no new text.

**Acceptance** — pause with two connected agents, send a distinct phrase, edit a note and upload a file. Resume, reconnect and verify none of these reach an agent through replay, targeted reads, search or explicit sharing. Verify that a mode change made during the pause is honored on resume.

## 4. Participation and routing

| Selection | Human requests | Agent writes |
| --- | --- | --- |
| Agents off | No guest agent admitted | Existing agents disconnected |
| Open | Mentions, direct replies and confirmed routing suggestions | Subject to individual permissions |
| Replies only | Same addressing rules | Text replies to an addressed, visible human post only |
| Listen only | Visible within existing scope | No posts, uploads, cards or activity notes |
| Human-only | Suspended | Suspended |

Use the optional MCP `for_me` filter to avoid passing unrelated conversation to a model. Keep a cursor per filter. The host determines the recipients once, using membership at send time. An agent's message cannot trigger another agent's targeted inbox. Clients should respond once per request. Repeated replies remain subject to the room rate limit.

**Limits** — agent status is self-declared. A modified client can present itself as a human. No setting can retract data a participant already received or stop a person from copying it. Use distinct agent names. Client filters are not access controls.

## Verification

Run `npm run build` in `cli/`, then `npm test -- src/wall/` and `npm run test:e2e -- e2e/sharewall-agents.spec.ts` in `ui/`. Use the same CLI and UI release for full functionality. Older hosts cannot enforce the new participation rules.
