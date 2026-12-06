# Shortlist

A personal job-search copilot for one person. Paste a job post and get a fit check, red flags and a tailored resume PDF built only from facts in your own profile. It also tracks applications, drafts cover letters, builds a bank of STAR stories and runs mock interviews, by text or by voice.

It is built to run on free tiers: Vercel Hobby, Neon, and Groq's free API.

## Read this first

- **One owner.** There is no sign-up. Exactly one account, the email in `OWNER_EMAIL`, can sign in. To use Shortlist you run your own copy with your own accounts and keys. There is no shared hosted version.
- **It does not invent facts.** A tailored resume may only use skills, numbers, titles and employers that exist in your profile bank. A check blocks anything else.
- **No scraping, no auto-submit.** Jobs come in by pasting text, a bookmarklet that sends the page you are looking at, Gmail job-alert labels you set up yourself, and public job feeds. You click submit on every application.
- **Your data goes to Groq.** Resume and job text is sent to Groq for AI features. Turn on Zero Data Retention in your Groq console if you want that.

## Stack

Next.js 16, React 19, TypeScript, Tailwind v4, Postgres with Drizzle, Better Auth, Groq (text, Whisper, Orpheus), Vitest and Playwright. Node 24 or newer and pnpm.

## Run it locally

```sh
pnpm install
cp .env.example .env.local   # then fill it in
pnpm db:migrate
OWNER_PASSWORD='at-least-12-characters' pnpm seed:owner
pnpm dev
```

With `GROQ_API_KEY` empty, development uses a fake AI provider that returns fixed answers, so you can click through the app with no key. Production refuses AI calls without a key.

`DATABASE_URL` can be any Postgres. `.env.example` explains every variable.

## Deploy

1. Create a Postgres database (Neon's pooled connection string works well) and run `pnpm db:migrate` against it.
2. Create a Vercel project from your fork. Set the variables from `.env.example`. `BETTER_AUTH_URL` must be your real site address.
3. Run `pnpm seed:owner` once against that database to create your account.
4. Optional: a Groq key (`GROQ_API_KEY`), Gmail job-alert intake (read-only scope, see section 9 of `docs/spec.md`), and `CRON_SECRET` for the daily intake job in `vercel.json`.

Voice questions use Groq's Orpheus model, which needs its terms accepted once in the Groq console. Until then the app shows questions as text.

## Checks

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm test:pg   # needs TEST_PG_URL, see docker-compose.test.yml
pnpm e2e
```

CI runs all of these on every pull request.

## Design

`docs/spec.md` holds the spec and design decisions. It was written for the original owner, so its setup section reads as personal notes.

## Licence

MIT, see `LICENSE`.
