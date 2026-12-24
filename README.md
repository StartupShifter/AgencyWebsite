This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Client portal

Login and signup use Better Auth + Convex. The onboarding library covers 42 topics and 141 questions, preserving the original 127 question IDs, with conditional routes, interactive answers, saved drafts, review, and a client dashboard.

Read [authentication setup](docs/authentication.md) and [onboarding setup and verification](docs/onboarding.md). Run `bun run dev:backend` alongside `bun run dev`. Google/Facebook require OAuth credentials. Live onboarding starts after the client accepts the versioned project-use notice; `http://localhost:3000/onboarding/preview` is a development-only preview with persistent local Convex drafts and a workspace at `/dashboard/preview`.

The [questionnaire review](docs/onboarding-review.md) records research, every original question’s revision, evidence verification, and the proposed satisfaction measurement plan. `docs/onboarding-questions.json` is the bootstrap reference; current live content can be exported from the admin editor.

Live onboarding definitions are now managed in the separate admin dashboard at `/dashboard/questionnaires`. Published snapshots are pinned per client, so global edits affect new entrants only. Read [versioning, setup and migration](docs/onboarding-versioning.md). The JSON and source question files are bootstrap references; use the admin editor for live changes.

## SEO reports

The SEO agents send short reports to `POST <convex site>/seo-report` (`convex/seoHttp.ts`). The payload and the queries are defined in [`agents/seo_contract`](../../agents/seo_contract/README.md); `convex/seoValidators.ts` enforces the same limits.

- Set `SEO_INGEST_TOKEN` (at least 32 random characters) on the Convex deployment, and give the same value to the SEO agents. It is not a Next.js variable.
- A report is stored under its site slug. The client sees it only after an administrator links the site in the admin **SEO** tab.
- `bun run test:seo-reports` checks the route, the plan rules and client isolation. It needs `bun run dev:backend` running and refuses any deployment that is not local.
- `bun run test:email-dashboard` does the same for the email routes, approvals and change requests, with the documents in `agents/email_contract/examples`. `bun scripts/check-email-graph.ts` and `bun scripts/check-email-view.ts` need no backend. Preview: `/dashboard/preview?view=email&email=premium` (or `one-time`, `empty`, `loading`, `error`).
- `bun run test:pinterest-dashboard` does the same for the Pinterest routes with `agents/pinterest_contract/examples`. `bun run check:pinterest` needs no backend. Preview: `/dashboard/preview?view=pinterest&pinterest=premium` (or `live`, `paused`, `expired`, `busy`, `one-time`, `empty`, `loading`, `error`).
- `bun run test:whatsapp-dashboard` does it for WhatsApp, with the documents in `agents/whatsapp_contract/examples`. `bun scripts/check-whatsapp-graph.ts` and `bun scripts/check-whatsapp-view.ts` need no backend. Preview: `/dashboard/preview?view=whatsapp&whatsapp=premium` (or `one-time`, `not-connected`, `not-connected-approved`, `approved`, `on`, `paused`, `problem`, `empty`, `loading`, `error`).
