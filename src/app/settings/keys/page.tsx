import { redirect } from "next/navigation";

// API keys live on Settings → Agents now: Custom makes one that acts as you,
// and Your agents lists them. Old links and bookmarks land there.
export default function ApiKeysPage() {
  redirect("/settings/agents");
}
