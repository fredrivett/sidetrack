import { auth } from "@/auth/better-auth";

export const runtime = "nodejs";

// OAuth discovery for /mcp, at the root as RFC 8414 and RFC 9728 place it:
// oauth-protected-resource tells claude.ai or ChatGPT which server signs it
// in, and oauth-authorization-server where that server's endpoints are.
// Better Auth's mcp plugin answers both; anything else is a 404 from it.
export const GET = (request: Request) => auth.handler(request);
