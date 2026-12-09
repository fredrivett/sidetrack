/**
 * The MCP server's address as OAuth names it: what apps ask for a token to,
 * and what each token is bound to (its audience). It must be the URL apps
 * connect to, so it comes from BETTER_AUTH_URL.
 */
export function mcpResource(baseUrl: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/mcp`;
}
