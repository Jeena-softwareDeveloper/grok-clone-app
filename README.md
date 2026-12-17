# Jeenora Desk

AI teammates across web, desktop, and mobile — each with its own memory, routines, connected apps, and isolated computer.

## Features

- Persistent AI agents with dedicated memory, threads, and scheduled routines
- Cloud & local sandboxes (E2B, Daytona, Docker, CreateOS, Boat) with browser and terminal control
- Multi-agent group chats, subagent delegation, and human-in-the-loop approvals
- App integrations via MCP, Composio, Pipedream Connect, and OpenAPI
- Built-in pages, dashboards, voice chat, and cross-platform sync across Web, Electron Desktop, and Expo Mobile
- Bring your own model keys (BYOK) or manage shared deployment defaults

## Stack

- **Frontend:** TypeScript, React 19, Vite, Tailwind CSS, Electron, Expo
- **Backend:** Hono, oRPC, PostgreSQL, Prisma, Better Auth, Graphile Worker
- **Runtime & Sandboxes:** Pi runtime, Docker, E2B, Daytona

## Local Development

```bash
pnpm install
cp .env.example .env
pnpm dev
```

- Web UI: `http://127.0.0.1:5173`
- API Health: `http://127.0.0.1:3100/internal/health`

## Deployment & Docs

See [`docs/`](./docs) for self-hosting, Docker Compose, Kubernetes, storage, backups, and release guides.

## License

Licensed under the [Apache License 2.0](./LICENSE). Third-party attributions are listed in [NOTICE](./NOTICE).
