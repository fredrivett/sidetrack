import { type AnyColumn, sql } from "drizzle-orm";
import type { AgentApp } from "./api-keys";

/**
 * The app an agent's API key was made for on Settings → Agents, such as
 * Claude Code, from the key's id: its own agent's app, or the key's when it
 * acts as its person. Null for any other key, or one since revoked, so the
 * board draws the plain agent avatar. Select it beside the row's key id.
 */
export function keyApp(keyId: AnyColumn) {
  return sql<AgentApp | null>`(select coalesce(a.app, k.app) from api_keys k left join agents a on a.user_id = k.user_id where k.id = ${keyId})`;
}
