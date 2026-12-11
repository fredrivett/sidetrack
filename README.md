![Sidetrack: the home for everything you get sidetracked by. A House chores list, where Claude is emailing roofers on one sub-item and Fred has the next.](docs/banner.png)

# Sidetrack

There's always something to do, and too much to keep track of. Some of it
solo, some shared, some you're hacking on with an agent.

Sidetrack gives each one a simple list, side by side, so you can see it all at
a glance.

Assign tasks to people, or agents, who automatically pick up the work and
report back as they go.

- 🤖 **Agent first.** Agents read and update your lists over
  [MCP](https://modelcontextprotocol.io), mark what they're working on, and
  link their pull requests
- 📁 **Lists, items and sub-items**, with emoji labels, due dates, repeats and
  drag to reorder
- 🗓️ **Brief, Board and Done** views that update live
- 👥 **Sharing.** Share a list with someone, or keep lists in a Space for a
  household or small team
- 🔀 **GitHub.** Pull requests that name an item link to it, and complete it
  when they merge ([setup](docs/github.md))
- 📜 **Audit log.** Every change is recorded with who made it: you, a
  collaborator, an agent or GitHub
- 📱 **Installable** as an app (PWA) on iPhone, iPad and Mac. On a Mac, open
  it in Safari and choose File → Add to Dock, or install it from Chrome or Edge

## Get started

- **Hosted:** sign up at [sidetrack.it](https://sidetrack.it).
- **Self-hosted:** run one Docker container on your own server. See the
  [self-hosting guide](docs/self-hosting.md).

## Connect an agent

Agents connect to the MCP server at `https://your-host/mcp`. Replace
`your-host` with your instance's address, such as `sidetrack.it`. The
**Agents** page in Settings shows each setup with your address filled in.

**claude.ai:** open Customize → Connectors, press **+ Add**, then **Add custom
connector**. Name it Sidetrack, give the URL `https://your-host/mcp`, and press
**Continue**. Keep the sign-in settings Claude fills in, press **Add**, then
**Connect**, sign in to Sidetrack and press **Allow**.

**ChatGPT:** on the web, open Plugins, press **+**, then **Add custom MCP
server**. Name it Sidetrack, give the Server URL `https://your-host/mcp`, and
leave authentication on **OAuth**. Tick **I understand and want to continue**,
press **Create as a plugin**, then install it, sign in to Sidetrack and press
**Allow**. Business and Enterprise plans can make changes; Pro can only read
your lists.

Disconnect either one from the Agents page; it stops working at once.

**Claude Code, Cursor and other clients** use a personal API key. Create one
from **API keys** in Settings, and copy it straight away: it's only shown
once. A personal key acts as you. To have Claude Code or Cursor work only on
the lists you pick instead, as an agent of its own, add it from **Settings →
Agents** and choose **As its own agent**.

```bash
claude mcp add --transport http --scope user sidetrack https://your-host/mcp \
  --header "Authorization: Bearer sk_…"
```

Other clients send the header `Authorization: Bearer sk_…`, or use
`https://your-host/mcp?key=sk_…` if they can't set headers.

- **A key in the URL is as secret as the key**, so keep that URL private.
- **Hosted clients such as claude.ai need a public HTTPS address** for a
  self-hosted instance (see
  [HTTPS and a domain](docs/self-hosting.md#https-and-a-domain)), and
  `BETTER_AUTH_URL` set to it. A client on the same machine can use
  `http://localhost:3000/mcp`.

Agents can read and search your lists, add, edit, complete and move items,
mark the item they're working on and report progress, link pull requests, and
manage sharing. They act as you. Their changes show in the audit log under
the app's or key's name.

## Contributing

Sidetrack is built with [Next.js](https://nextjs.org),
[React](https://react.dev), [SQLite](https://www.sqlite.org) via
[Drizzle ORM](https://orm.drizzle.team), and
[Tailwind CSS](https://tailwindcss.com) with [shadcn/ui](https://ui.shadcn.com).
See [`CONTRIBUTING.md`](./CONTRIBUTING.md) to run it locally and make changes.

## License

Sidetrack is licensed under the
[GNU Affero General Public License, version 3 (AGPL-3.0-only)](./LICENSE).
Copyright © 2026 Jotmake Limited. In short:

- You may use, copy, modify, self-host and redistribute Sidetrack for any
  purpose, including commercially.
- If you modify it and let other people use it over a network, such as by
  hosting it for them, you must offer them your modified source code under
  the same license.

See [`LICENSE`](./LICENSE) for the full terms. Versions released before the
switch to the AGPL remain under the
[FSL-1.1-ALv2](https://github.com/fredrivett/sidetrack/blob/d5d4a56c6285cd916b8a54692aa6d52c8ebd5efb/LICENSE.md)
they shipped with, and each converts to the
[Apache License, Version 2.0](https://www.apache.org/licenses/LICENSE-2.0) two
years after its release.
