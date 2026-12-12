# dorpon · দর্পণ

Dorpon collects news from international RSS feeds, groups coverage of the same event, and translates articles into Bangla. Science (বিজ্ঞান) is the first active section.

[![Node.js](https://img.shields.io/badge/Node.js-22.12%2B%20%7C%2024-339933?style=for-the-badge&logo=node.js&logoColor=white)](https://nodejs.org/)
[![pnpm](https://img.shields.io/badge/pnpm-10.34.9-F69220?style=for-the-badge&logo=pnpm&logoColor=white)](https://pnpm.io/)
[![Next.js](https://img.shields.io/badge/Next.js-16-black?style=for-the-badge&logo=next.js)](https://nextjs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![MongoDB](https://img.shields.io/badge/MongoDB-Database-47A248?style=for-the-badge&logo=mongodb&logoColor=white)](https://www.mongodb.com/)
[![Workers AI](https://img.shields.io/badge/Cloudflare-Workers_AI-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)](https://developers.cloudflare.com/workers-ai/)

---

## Table of Contents

- [About](#about)
- [Monorepo Architecture](#monorepo-architecture)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Getting Started](#getting-started)
- [Root Monorepo Scripts](#root-monorepo-scripts)
- [Environment Configuration](#environment-configuration)
- [API and MCP](#api-and-mcp)
- [Deployment](#deployment)
- [Contributing](#contributing)
- [License](#license)
- [Contact](#contact)

---

## About

**Dorpon** presents translated reports in a newspaper layout with a lead story, a latest-news column and an archive. The pipeline collects headlines and snippets from six approved publishers, filters for science, and groups coverage of the same event. It translates an original report for each selected story, then saves the Bangla article with its translated source and links to related coverage.

The reader and backend share TypeScript types and Zod schemas for articles, sources, and pipeline progress. Next.js serves the reader, Hono runs the collection and translation pipeline, and MongoDB stores articles and job state.

---

## Monorepo Architecture

```text
dorpon/
├── apps/
│   ├── web/             # Next.js reader and pipeline controls
│   └── server/          # Hono REST API, RSS pipeline, scheduler, and MCP server
├── packages/
│   └── shared/          # TypeScript types, Zod schemas, and the source allowlist
├── render.yaml          # Render backend configuration
├── pnpm-workspace.yaml  # Workspace package discovery
└── turbo.json           # Build and typecheck dependencies
```

---

## Features

- **Science news from six publishers.** The approved feeds include ScienceAlert, Live Science, BBC Science Focus, Popular Science, Quanta Magazine, and Phys.org.
- **Manual refresh.** Select **নতুন খবর** to start collection and follow progress. Without a web API secret the button opens the latest published stories.
- **Two collection modes.** The standard run looks for up to four science stories covered by multiple publishers in the past 24 hours. When available, the latest-news fallback can select one recent science story per publisher.
- **Bangla article translation.** The pipeline preserves supported source structure, including headings, links, quotes, and lists. The editor translates image descriptions and credits alongside the complete report. It checks segment coverage, numerals per text group, English prose, repeated link text and suspiciously short passages. Each batch contains up to 16 spans and 1,800 source characters. A failed batch gets up to two retries. When individual paragraphs fail validation, only those paragraphs are requested again. A separate headline request can repair the title without retranslating the report. Other selected stories get their first turn before an alternate publisher is tried. The reader links to the original reporting.
- **Customizable reader.** Search headlines, bookmark stories in the browser, switch between grid and list views, and adjust text size, reading width, spacing, and theme. Noto Serif Bengali is the default. Readers can choose Bornomala Vintage for headlines and articles.
- **Automatic and manual refresh.** A visit can start a background job when no run has completed in the previous 24 hours. The reader also offers manual runs and shows their progress.
- **REST and MCP access.** External clients can read published news, and authorized clients can run the pipeline or register an approved feed.

---

### Adding sections

The active sections come from [approved feeds](packages/shared/src/constants/news-sources.ts). Give each publisher domain a single category from [the category registry](packages/shared/src/constants/categories.ts). The pipeline filters reports and reconciles duplicate coverage within each section. The ranked run applies its story limit across all sections. Check article extraction and translation for each new publisher before enabling its feed.

## Tech Stack

| Area | Technologies |
|---|---|
| Web reader | Next.js 16 App Router, React 19, Tailwind CSS 3, Radix UI, and Lucide React |
| Backend | Node.js, Hono, Mongoose, and MongoDB |
| News processing | RSS Parser, Cheerio, Cloudflare Workers AI structured output, and node-cron |
| Shared validation | TypeScript 5 and Zod 4 |
| Workspace tooling | pnpm 10, Turborepo, and Node.js test runner |
| Production | Vercel for the reader, Render for the API and pipeline |

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) 24.x or 22.12+ on the 22.x line
- [pnpm](https://pnpm.io/installation) 10.34.9, as pinned in the root manifest
- A reachable MongoDB instance and a [Cloudflare Workers Free account with a Workers AI API token](https://developers.cloudflare.com/workers-ai/get-started/rest-api/)

### Initial Monorepo Setup

```sh
git clone https://github.com/AbdullahAlMaksud/dorpon.git
cd dorpon
pnpm install --frozen-lockfile
```

For **reader-only development**, set `NEWS_API_URL` in `apps/web/.env.local` to a running Dorpon API and `SITE_URL` to `http://localhost:3000`. Run `pnpm dev:reader`. Leaving `API_SECRET` unset disables manual and visit-triggered collection in the reader.

For **local collection and translation** follow these steps.

1. Copy [apps/server/.env.example](apps/server/.env.example) to `apps/server/.env`. Set `MONGODB_URI`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, and an `API_SECRET` of at least 32 characters.
2. Copy [apps/web/.env.example](apps/web/.env.example) to `apps/web/.env.local`. Set `SITE_URL=http://localhost:3000`, keep `NEWS_API_URL=http://127.0.0.1:4000`, and use the same `API_SECRET`.
3. Start the reader and API from the repository root.

```sh
pnpm dev
```

Open the [local reader](http://localhost:3000). The backend registers the default RSS feeds at startup. With the API running, use `pnpm pipeline:run` to request the first batch. The number of published stories depends on available coverage and successful translations.

---

## Root Monorepo Scripts

| Command | Description |
|---|---|
| `pnpm dev:reader` | Builds shared types and starts only the reader against a configured API. |
| `pnpm dev` | Builds the shared package and starts the workspace development tasks. |
| `pnpm build` | Builds the shared package, backend, and reader. The reader build uses the configured news API to generate the sitemap. |
| `pnpm typecheck` | Checks TypeScript across the workspace. |
| `pnpm seed` | Builds the shared package and registers the default RSS sources in MongoDB. |
| `pnpm pipeline:run` | Starts and monitors a news run against the running local API. |
| `pnpm --filter @dorpon/server test` | Runs backend tests for article extraction, headline and numeral validation, and refresh behavior. |
| `pnpm --filter @dorpon/server mcp:check` | Checks MCP tool discovery, news lookup, and mutation authorization against the running local API. |

---

## Environment Configuration

| Service | Setting | Purpose |
|---|---|---|
| API | `MONGODB_URI` | MongoDB connection string. |
| API | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | Cloudflare account ID and account-scoped Workers AI token. The API calls `@cf/google/gemma-4-26b-a4b-it` directly. |
| API and reader | `API_SECRET` | Shared server-side secret for protected pipeline requests. |
| API | `CORS_ORIGINS` | Comma-separated browser origins allowed by the API. |
| API | `PIPELINE_CRON`, `PIPELINE_TIMEZONE` | Schedule for the running backend. The defaults are 07:00 in `Asia/Dhaka`. |
| Reader | `NEWS_API_URL`, `SITE_URL` | Backend API origin and public reader origin. |

Keep credentials in local environment files or the hosting provider’s secret settings.

---

## API and MCP

The public REST API exposes `GET /health`, `GET /api/v1/news`, and `GET /api/v1/news/:id`. The news list accepts `category`, `page`, `limit`, `sort` (ranked or latest), and `q` (literal headline search up to 100 characters).

Connect MCP clients with Streamable HTTP at `/mcp` on the configured API. The server accepts MCP requests over `POST`.

| MCP tool | Access | Purpose |
|---|---|---|
| `get_trending_news` | Public | Reads ranked news with Bangla translations and source links. |
| `trigger_news_pipeline` | `x-api-secret` required | Runs the news pipeline and returns the result. |
| `add_news_source` | `x-api-secret` required | Registers an approved RSS or Atom feed. |

---

## Deployment

- **Render** builds and runs the backend from `main` using [render.yaml](render.yaml). Free-tier idling can delay a first request and prevent an in-process scheduled run while the service is asleep. Previously saved articles remain available after the API wakes.
- **Vercel** serves the reader from `apps/web` using [apps/web/vercel.json](apps/web/vercel.json). From the linked repository root, run `vercel deploy --prod --scope al-maksud-labs` to deploy the production reader.
- **Cloudflare Workers AI.** Set the account ID and token in the Render service environment before deploying the backend. Use the Workers Free plan for a hard daily limit of 10,000 Neurons. The allowance resets at 00:00 UTC. Check usage in the Workers AI dashboard. [Pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)

---

## Contributing

1. Fork the repository and create a branch for your change.
2. Run `pnpm typecheck` and `pnpm --filter @dorpon/server test`.
3. Use a descriptive commit message, such as `docs: expand setup instructions`.
4. Push your branch and open a pull request.

---

## License

The repository does not declare a project-wide license. See the bundled [UI component license](apps/web/src/components/ui/LICENSE.md) and [font notice](apps/web/public/brand/font-license.txt) for their respective terms.

---

## Contact

**Abdullah Al Maksud**

[maksud.workspace@gmail.com](mailto:maksud.workspace@gmail.com) · [Website](https://abdullahalmaksud.com/) · [LinkedIn](https://linkedin.com/in/AbdullahAlMaksud) · [GitHub](https://github.com/AbdullahAlMaksud)
