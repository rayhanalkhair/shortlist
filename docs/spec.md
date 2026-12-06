# Shortlist: spec and design

Status: draft for approval · 2026-11-30 · owner: Enigma
Plan and build order: `.rotor/shortlist/plan.md`. Items marked *(verify)* are platform facts to confirm during the build, not assumptions to build on.

## 1. Spec

**Goal:** a personal job-search copilot that turns a pasted job post into a fit check and a truthful, tailored resume PDF, and tracks the application, at zero running cost.

**Why now:** Enigma is applying to jobs now. Phase 1a must be usable within weeks, and polish can wait.

**Non-goals (phase 1):**
- No job aggregator, cron or scraping (phase 3).
- No LinkedIn automation and no auto-submit, ever. Enigma clicks submit.
- No multi-user sign-up. One account; guests only through a share link (phase 3).
- No Bahasa resume template yet (phase 2). The UI ships with EN and ID strings per the stack.
- No storing uploaded resume PDFs (D6).
- No deleting jobs; withdraw them instead.

**Anti-goals (a failure even if it works):**
- A tailored resume claims a skill, number, title or employer that is not in the profile bank.
- A paid bill appears. All AI runs on Groq's free tier; hosting and DB run on free tiers.

**Stories and acceptance (phase 1a):**

| # | Story | Acceptance |
| --- | --- | --- |
| S1 | As Enigma, I can import my current resume (PDF ≤ 4 MB or pasted text), so I don't type my history by hand. | A 2-page PDF becomes a review screen. Nothing is saved until I click Apply. I can discard an import. |
| S2 | As Enigma, I can edit my profile bank, so every resume draws from facts I approved. | Items, bullets and skills can be created, edited, reordered (buttons, not only drag) and deleted. Each bullet keeps a stable id. |
| S3 | As Enigma, I can paste a job (text, or a URL), so it's parsed into a structured job. | Title, company, location, work mode, salary (amount + ISO currency) and requirements show within ~10 s. The same text pasted twice opens the existing job. A failed parse keeps my text. |
| S4 | As Enigma, I see red flags on a job, so I skip scams and vague posts. | Each flag shows a code, a severity and evidence quoted verbatim from the post. The quality label (ok, caution, avoid) is derived from the flags. |
| S5 | As Enigma, I see a fit score and a gap list, so I know whether to apply. | A score from 0 to 100, plus each requirement marked met, partial or missing, with links to the bank items that back it up. It is marked stale after bank edits. |
| S6 | As Enigma, I get a tailored resume for a job, so I apply with a targeted CV. | The fabrication check passes on creation, edit and freeze. A frozen version is read-only, can't be changed by later bank edits, and downloads as an EN ATS-style PDF. |
| S7 | As Enigma, I track each job's status, so I know where every application stands. | Status: saved, applied, interview, offer, rejected or withdrawn. The first time a job is set to "applied", the date is stamped. The list filters by status, 25 per page (max 100). |
| S8 | As Enigma, I see today's AI quota, so a limit never surprises me mid-application. | The header shows tokens used today per model. Every AI action shows a blocked state with the reset time when a limit would be broken. |

**Phase 1b stories:** an AI resume critic on a frozen version (S9), and a cover letter for a job using the same bank-only rule (S10).

**Risks:**
- Groq's 8K tokens-per-minute limit is about the size of one request. Mitigated by the token budget, short id aliases and compact inputs (§5).
- gpt-oss-120b's writing quality may fall short. Mitigated by the provider seam: moving writing to another provider is an adapter plus a config change.
- Groq's free catalog changes (Llama left in Aug 2026). Model ids live in one config file.
- Job sites block server-side fetches. Pasting text always works; the URL fetch is best effort.
- Groq's data page says inputs are not retained by default and offers Zero Data Retention. It says nothing about training. Setup step: enable ZDR.
- The quota guard sees only calls logged in this DB. Groq's own 429 is the real backstop. Previews and local runs use the fake provider by default.
- **Security trigger: yes.** It covers auth, file upload, server-side URL fetch and the quota guard.

## 2. Decisions (do not reopen)

| # | Decision | Why |
| --- | --- | --- |
| D1 | Single account, sign-up disabled. `owner_id` on every user-data table. The guest share link comes in phase 3. | Simplest safe model; insurance for friends later. |
| D2 | Markets: Indonesia and remote/overseas, EN first. Salary is stored as amount + ISO 4217 currency. Each resume version has a `locale`. | Supporting both costs only two columns now. |
| D3 | Phase 1a = import, job paste and parse with red flags, fit + gaps, tailored PDF, minimal tracker. 1b = critic, cover letter. | Enigma is applying now. |
| D4 | AI runs on the Groq free tier: `openai/gpt-oss-20b` for parse, red flags and fit; `openai/gpt-oss-120b` for import, tailoring, critic and cover letter. A quota guard replaces the spend cap. | Zero spend. Per-app exception to the stack's Claude default. |
| D5 | Bank-only rule: AI may select, reorder and rephrase, never invent. Enforced by the fabrication check (§6.4) on creation, edit and freeze. | Anti-goal 1. |
| D6 | Uploaded PDFs are text-extracted in memory and not stored. `resume_imports.raw_text` is cleared on apply or discard. R2 is not used in phase 1. | Zero spend, less PII kept. *(Claude's call)* |
| D7 | Spec lives in `docs/spec.md`; plan, ledger and bridge in `.rotor/shortlist/`. | Agreed at intake. |
| D8 | DB driver: `pg` (node-postgres Pool) against Neon's pooled URL everywhere, for interactive transactions. Unit DB tests use PGlite. Transaction, trigger and E2E tests use real Postgres (CI service container, local Docker). | neon-http has no interactive transactions *(verify)*; PGlite would hide that. *(Claude's call)* |

## 3. Architecture

<!-- slop-ok: exact title of the vault note -->
Default stack (vault: Personal Projects — Default Stack Reference), except for AI (D4), R2 (D6) and the driver (D8).

```
src/
  config/app.ts            APP = { name: "Shortlist", ... }  ← the only place the name lives
  config/ai.ts             feature → { provider, model, maxOutputTokens, reasoningEffort, promptVersion }
  lib/db/                  Drizzle client (pg Pool) + schema/
  lib/ai/                  AiClient interface, createAiClient() (the only factory, always wraps the quota guard), groq adapter, fake adapter, aliases
  lib/auth/                Better Auth server + client, requireOwner(), ownerAction()
  lib/fetch/               safeFetchText(url)
  lib/pdf/                 extractPdfText(buffer)
  features/
    profile/   {service, schema, actions, ui}
    imports/   {service, schema, actions, ui, prompt}
    jobs/      {service, schema, actions, ui, prompt}      parse + red flags
    fit/       {service, schema, compact, ui, prompt}
    resumes/   {service, schema, actions, ui, prompt, verify, pdf}
    quota/     {service, ui}
  proxy.ts                 optimistic redirect only (Next 16 name; verify)
  app/[...routes]
```

**Entry points:**
- Server Actions for all UI mutations. Every one is built with `ownerAction(schema, fn)`, which first calls `requireOwner()` (session exists and `session.user.email === env.OWNER_EMAIL`), then parses the input with Zod, then calls the service. The session is checked before the input is parsed, so a signed-out caller learns nothing about an action's shape from its validation errors. The proxy redirect is only for UX; the real check is inside each action and route. Route handlers use `withOwner(...)` (401 with no session, 403 for a non-owner). Public routes are an explicit allowlist, per route and per verb, in `test/auth/sweep.ts`; the sweep fails on anything else.
- `GET /api/resume-versions/[id]/pdf` and `GET /api/cover-letters/[id]/pdf` (owner only).
- `GET /api/health`.
- Pages and actions that call AI set `export const maxDuration = 60` *(verify the Hobby limit)*.

**Results:** services return `{ ok: true, data } | { ok: false, error: { code, message } }`. Codes: `validation | unauthorized | not_found | forbidden | conflict | upstream | limit | schema | truncated` (`unauthorized` means no session; `forbidden` means signed in but not the owner). A `limit` error may carry `resetsAt` (ISO time) when the reset is known.

**Auth details:**
- Better Auth uses email + password with sign-up disabled.
- The owner is created by `scripts/seed-owner.ts` through Better Auth's server API or password hasher *(verify that this works with sign-up disabled)*.
- Rate limit storage is `database`, not memory (verified: `rateLimit.storage: "database"`). Sign-in is limited to 5 attempts a minute per client address.
- **Deployment rule:** Better Auth keys the limiter on a single-value `x-forwarded-for`. That is safe only where the host overwrites the header with the real client address (Vercel documents that it does; confirm once on a preview). On any other host, set `advanced.ipAddress.trustedProxies` first. A test pins this behaviour.
- A second layer keeps strangers out even if the sign-up flag regressed: the user table refuses any email but `OWNER_EMAIL`.

## 4. Data model (Drizzle, Postgres 16+)

Better Auth's tables (`user`, `session`, `account`, `verification`, plus rate limit) come from its generator using the `relations-v2` adapter. All ids are `uuid` with default `gen_random_uuid()`. All timestamps are `timestamptz`, stored in UTC. `owner_id uuid not null references user(id)`. Every query filters by `owner_id` in SQL.

| Table | Columns | Constraints / indexes |
| --- | --- | --- |
| `profile` | owner_id PK, full_name, headline, email, phone, location, links jsonb `[{label,url}]`, summary text, updated_at | one row per owner |
| `profile_items` | id, owner_id, kind enum(`experience`,`project`,`education`,`certification`), title, org, location, start_date date null, end_date date null, is_current bool, bullets jsonb `[{id: uuid, text}]`, tags text[], sort_order int, created_at, updated_at | idx(owner_id, kind, sort_order) |
| `skills` | id, owner_id, name, category null, created_at | unique index (owner_id, lower(name)) |
| `resume_imports` | id, owner_id, source enum(`pdf`,`text`), raw_text null, status enum(`parsed`,`applied`,`discarded`,`failed`), parsed jsonb null, ai_call_id null, created_at, resolved_at null | idx(owner_id, created_at). raw_text and parsed are nulled on apply or discard. |
| `jobs` | id, owner_id, source_url null, raw_text, content_hash, title, company null, location null, work_mode enum, employment_type null, seniority null, salary_min numeric null, salary_max numeric null, salary_currency char(3) null (ISO 4217, validated in code; invalid → null), salary_period enum(`year`,`month`,`hour`) null, language enum(`en`,`id`,`other`), must_haves jsonb, nice_to_haves jsonb, responsibilities jsonb, red_flags jsonb, quality enum(`ok`,`caution`,`avoid`), status enum(`saved`,`applied`,`interview`,`offer`,`rejected`,`withdrawn`) default `saved`, applied_at null, notes null, created_at, updated_at | unique(owner_id, content_hash); idx(owner_id, status, updated_at desc). No delete in 1a. |
| `fit_assessments` | id, owner_id, job_id → jobs on delete restrict, score int check 0..100, verdict enum(`strong`,`possible`,`stretch`,`skip`), requirements jsonb, relevant_item_ids uuid[], summary, profile_hash, ai_call_id, created_at | idx(job_id, created_at desc); the latest row wins |
| `resume_versions` | id, owner_id, job_id null → jobs on delete restrict, parent_id null → resume_versions on delete restrict, version int, locale char(2) default `en`, template default `ats-en`, content jsonb (`ResumeDoc`, §5), warnings jsonb, status enum(`draft`,`frozen`), frozen_at null, idempotency_key uuid null, ai_call_id null, created_at | unique(owner_id, job_id, version) NULLS NOT DISTINCT; unique(idempotency_key) |
| `ai_calls` | id, owner_id, feature text with a CHECK listing the allowed features (a later phase adds a feature by replacing the CHECK in its own migration, with no enum hazards), target_id uuid null (the job, version, turn or email the call is for; used for the "one pending call per feature + target" rule), provider, model, prompt_version, est_tokens int, input_tokens null, output_tokens null, total_tokens null, latency_ms null, finish_reason null, status enum(`pending`,`ok`,`schema_error`,`truncated`,`rate_limited`,`upstream_error`,`blocked_quota`), error_code null, created_at | idx(model, created_at) |

**Phase 1b adds:** `reviews` (id, owner_id, resume_version_id → resume_versions restrict, type enum(`ai`,`human`), reviewer_name null, score null check 0..100, summary, items jsonb `[{section, target, severity, issue, suggestion}]`, ai_call_id null, created_at; each run adds a row and the newest is shown) and `cover_letters` (id, owner_id, job_id → jobs restrict, resume_version_id null → resume_versions restrict, version, content jsonb, warnings jsonb, status draft/frozen, frozen_at, idempotency_key unique, ai_call_id null, created_at; unique(owner_id, job_id, version) NULLS NOT DISTINCT; the same frozen and TRUNCATE triggers as `resume_versions`). `comments` waits for phase 3.

**Rules:**
- **Frozen immutability.** A `BEFORE UPDATE OR DELETE` trigger on `resume_versions` raises an error when `OLD.status = 'frozen'`, so the draft-to-frozen update itself is allowed. It is a hand-written SQL migration (`drizzle-kit generate --custom`), because drizzle-kit doesn't generate triggers. Restrict FKs mean nothing cascades into a frozen row. A second trigger blocks `TRUNCATE`. Both guard against application bugs, not against someone who owns the table and can disable triggers.
- **Stale pending calls.** A `pending` `ai_calls` row older than 90 seconds belongs to a call that died. The quota guard closes it as `upstream_error` / `abandoned` before it reserves, so it cannot block retries or count against the quota forever.
- **New version number** = `max(version) + 1` for (owner, job) inside a transaction. A unique violation maps to `conflict`.
- The PDF is always rendered from `content`; it is never stored.
- `content_hash` = sha256 of the whitespace-normalised raw text. A concurrent duplicate insert catches the unique violation and returns the existing job.

## 5. AI layer

**Adapter:** `createAiClient()` is the only way to get an `AiClient`, and it always wraps the quota guard. A test asserts that no other module imports the adapters directly.

`generate<T>({ feature, system, input, schema })` runs these steps:
1. Insert a `pending` `ai_calls` row with `est_tokens`.
2. Call the provider.
3. Update the row with usage, `finish_reason` and status.

**Groq adapter:**
- Uses the OpenAI-compatible `POST /openai/v1/chat/completions` with `response_format: { type: "json_schema", json_schema: { strict: true, schema } }` and `reasoning_effort: "low"` *(verify for gpt-oss on Groq)*.
- `finish_reason: "length"` → `truncated`.
- The response is parsed again with the same Zod schema.

**JSON schema for Groq:** `toGroqSchema(zod)` wraps `z.toJSONSchema` and strips what strict mode rejects (`$schema`, `format`, numeric and length bounds). The exact list comes from the schema spike (plan 1.3). Bounds are enforced in Zod after parsing.

**Other rules:**
- **Strict-mode rule:** every property is required and `additionalProperties: false`. Schemas use `.nullable()`, never `.optional()`.
- **Aliases:** prompts never contain uuids. Items are `i1…`, bullets `i1.b2`, skills by name. `lib/ai/aliases.ts` maps them back to ids after parsing. An unknown alias is a fabrication failure.
- **Fake adapter:** returns fixture JSON per feature, for tests, E2E and runs without a key. It is the default when `GROQ_API_KEY` is unset in development and tests. A production build (previews included) fails closed instead: with no key and no explicit `AI_PROVIDER=fake`, every AI call returns an error and nothing is written.

**Groq limits** (per model, per org; confirm in the console): 30 req/min, 1K req/day, 8K tokens/min, 200K tokens/day. The day resets at 00:00 UTC.

**Quota guard,** run before every call, per model:
1. `est = ceil((system + JSON schema + input chars) / 3.5) + maxOutputTokens`. If `est > 7,200`, return `limit` ("input too large"). Callers shrink their inputs first.
2. Last 60 s: the sum of `coalesce(total_tokens, est_tokens)`, including pending rows, plus `est` must stay at or under 8,000. The count of calls must stay under 30.
3. Since 00:00 UTC: tokens plus `est` must stay at or under 190K, and calls under 950. Otherwise `limit`, "resets at 07:00 WIB".
4. An upstream 429 → `rate_limited` → `limit` with Groq's retry-after. There are no automatic retry loops.

**Prompts:** live in `features/<f>/prompt.ts`, exporting `PROMPT_VERSION`, `system` and `buildInput()`. Evals are fixture-based in Vitest. `pnpm smoke:groq` runs a manual live check.

### 5.1 Per-feature calls

| Feature | Model | Max out | Input cap | Output schema |
| --- | --- | --- | --- | --- |
| `import` | gpt-oss-120b | 2,500 | resume text cut to 10K chars | `ImportParse` |
| `parse_job` | gpt-oss-20b | 1,500 | job text cut to 12K chars | `JobParse` |
| `fit` | gpt-oss-20b | 1,200 | compact profile + requirements, budgeted | `FitResult` |
| `tailor` | gpt-oss-120b | 2,000 | relevant items (aliased), job summary, gaps, budgeted | `TailorResult` |
| `critic` (1b) | gpt-oss-120b | 1,500 | `ResumeDoc` text + job summary | `CriticResult` |
| `cover_letter` (1b) | gpt-oss-120b | 1,200 | job summary, `ResumeDoc` text, header | `CoverLetterResult` |

```ts
const Alias = z.string();                       // "i3" or "i3.b2", mapped back in code
const Severity = z.enum(["low", "medium", "high"]);

const ImportParse = z.object({
  header: z.object({ fullName: z.string(), headline: z.string().nullable(), email: z.string().nullable(),
    phone: z.string().nullable(), location: z.string().nullable(),
    links: z.array(z.object({ label: z.string(), url: z.string() })) }),
  summary: z.string().nullable(),
  items: z.array(z.object({
    kind: z.enum(["experience", "project", "education", "certification"]),
    title: z.string(), org: z.string().nullable(), location: z.string().nullable(),
    startDate: z.string().nullable(), endDate: z.string().nullable(), isCurrent: z.boolean(), // "YYYY-MM"
    bullets: z.array(z.string()) })),
  skills: z.array(z.object({ name: z.string(), category: z.string().nullable() })),
});

const Requirement = z.object({ text: z.string(), skill: z.string().nullable() });
const JobParse = z.object({
  title: z.string(), company: z.string().nullable(), location: z.string().nullable(),
  workMode: z.enum(["remote", "hybrid", "onsite", "unknown"]),
  employmentType: z.string().nullable(), seniority: z.string().nullable(),
  salary: z.object({ min: z.number().nullable(), max: z.number().nullable(),
    currency: z.string().nullable(), period: z.enum(["year", "month", "hour"]).nullable() }),
  language: z.enum(["en", "id", "other"]),
  mustHaves: z.array(Requirement), niceToHaves: z.array(Requirement), responsibilities: z.array(z.string()),
  redFlags: z.array(z.object({
    code: z.enum(["upfront_fee", "off_platform_contact", "unrealistic_pay", "vague_role", "no_company",
      "personal_data_request", "mismatched_seniority", "other"]),
    severity: Severity, evidence: z.string() })),
});
// In code: a flag whose evidence is not a normalised substring of the post is dropped.
// quality = any high → "avoid"; any medium → "caution"; else "ok". Currency not ISO 4217 → null.

const FitResult = z.object({
  score: z.number().int(),                       // clamped 0..100 in code
  verdict: z.enum(["strong", "possible", "stretch", "skip"]),
  requirements: z.array(z.object({ text: z.string(), kind: z.enum(["must", "nice"]),
    status: z.enum(["met", "partial", "missing"]), evidence: z.array(Alias), note: z.string().nullable() })),
  relevantItems: z.array(Alias),
  summary: z.string(),
});

const TailorResult = z.object({
  summary: z.string(),
  items: z.array(z.object({ item: Alias,
    bullets: z.array(z.object({ text: z.string(), sources: z.array(Alias) })) })),
  skills: z.array(z.string()),
  omittedGaps: z.array(z.string()),
});

// Stored in resume_versions.content. Built in code: AI text + a snapshot of bank fields.
const ResumeDoc = z.object({
  header: z.object({ fullName: z.string(), headline: z.string().nullable(), email: z.string().nullable(),
    phone: z.string().nullable(), location: z.string().nullable(),
    links: z.array(z.object({ label: z.string(), url: z.string() })) }),
  summary: z.string(),
  sections: z.array(z.object({
    kind: z.enum(["experience", "project", "education", "certification"]),
    items: z.array(z.object({
      sourceItemId: z.string().uuid(),
      title: z.string(), org: z.string().nullable(), location: z.string().nullable(),   // snapshot
      startDate: z.string().nullable(), endDate: z.string().nullable(), isCurrent: z.boolean(), // snapshot
      bullets: z.array(z.object({ text: z.string(), sourceBulletIds: z.array(z.string().uuid()) })) })) })),
  skills: z.array(z.string()),
});

// 1b
const CriticResult = z.object({ score: z.number().int(), summary: z.string(),
  items: z.array(z.object({ section: z.string(), targetRef: z.string().nullable(), severity: Severity,
    issue: z.string(), suggestion: z.string() })) });
const CoverLetterResult = z.object({ greeting: z.string(),
  paragraphs: z.array(z.object({ text: z.string(), sources: z.array(Alias) })), closing: z.string() });
```

## 6. Key flows

**6.1 Import.**
- PDF ≤ 4 MB (under Vercel's 4.5 MB request cap, *verify*), with magic bytes `%PDF-`, a 10-page cap and a 10 s extraction timeout. Or text ≤ 20K chars.
- Extraction runs in memory. Under 200 chars of extracted text (a scanned PDF) → "paste the text instead".
- The `import` AI call runs, then the review screen shows the result.
- **Apply** (one transaction) writes `profile`, `profile_items` (new bullet uuids) and `skills`, merging skill names already in the bank, then clears `raw_text` and `parsed`.
- **Discard** only clears them.

**6.2 Job paste.**
- Text, URL or both. A URL goes through `safeFetchText`:
  - https on port 443 only; no userinfo.
  - Resolve DNS, reject private, loopback, link-local, CGNAT (100.64/10), 0.0.0.0, fc00::/7 and IPv4-mapped IPv6 addresses. Decimal and hex IP forms are normalised first.
  - Connect to the resolved, checked IP (no re-resolve, which blocks DNS rebinding).
  - Redirects are followed manually, at most 3, with every hop re-checked.
  - 10 s timeout; streamed 2 MB cap whether or not Content-Length is present; reject compressed bodies that expand past the cap.
  - HTML is stripped to text.
- If the fetch fails, the form keeps the URL and the text and asks for the pasted text. A failed parse also keeps the text.
- The content hash is checked first; a duplicate opens the existing job without an AI call.

**6.3 Fit.**
- The compact profile is skills plus, per item, alias, kind, title, org, years and up to 3 bullets cut to 160 chars.
- If the request is still over budget, bullets are dropped from the oldest items first.
- `profile_hash` (a hash of the bank) marks an assessment stale.

**6.4 Fabrication check** (`lib/verify/`, deterministic, shared by resumes and cover letters). It runs after the AI and again on every edit and on freeze.

**Hard fails** (nothing is saved, or the freeze is refused):
1. An unknown alias or id.
2. A bullet source that doesn't belong to its own item.
3. A skill that isn't in the bank.
4. A number in a bullet or the summary that isn't in its sources (or the bank, for the summary). Numbers are normalised before comparing: strip separators and trailing punctuation, and compare `5M` with `5,000,000` and `10%` with `10 %`.

**Warnings** (shown inline; freezing needs each one acknowledged):
- A capitalised term or known tech term in the summary or a bullet that doesn't appear anywhere in the bank text (items, bullets, skills, header).
- This catches an injected "Google" or "Kubernetes" without failing on normal rephrasing. *(Claude's call: hard-failing on prose would be too noisy.)*

**Re-runs:** tailor claims its `idempotency_key` (it inserts the draft row as pending) **before** the AI call. A repeat with the same key returns that row. Import, parse and fit disable the button while running, and the server ignores a second call when a `pending` `ai_calls` row exists for the same feature and target.

**Cover letters (S10).**
- A letter is written from the job's newest frozen resume; without one there is no AI call. Contact details are not sent to the model.
- Paragraph sources are stored as bank entry or bullet ids. A number in a paragraph must be in its sources, or in the profile headline or summary. The greeting and closing take no numbers.
- The job's title and company may be named only in application phrasings ("applying for the X role at Y", "I would like to join Y"). Any other mention of a company the profile does not list as an employer is a warning, and title words elsewhere are checked like any other.
- Only a greeting's opening words and a closing's sign-off are excused from the checks.
- Before writing, bullets, a summary or skills the profile no longer backs are left out of what the model sees.

**Critic (S9).** Runs on frozen versions only. The resume goes without contact details; over budget, bullets are dropped from the end. A target id the model was not shown is dropped, not shown.

**6.5 Versions.**
- A draft can be edited and is saved in place, after re-verifying.
- Freeze re-verifies, then sets `status` and `frozen_at`.
- Editing a frozen version clones it into a new draft at max+1, with `parent_id` set.
- A frozen version is read-only. The PDF is watermarked "draft" until the version is frozen.
- The job page lists all versions.

## 7. Screens (phase 1a)

Reading this as: a daily working tool for one job seeker; energy calm; rhythm even; motion hover. **Confirmed by Enigma 2026-11-30.** Design system: §11.

| Route | Main action | Empty state |
| --- | --- | --- |
| `/sign-in` | Sign in | none |
| `/jobs` (home) | Paste a job | "Paste your first job post to get a fit check." |
| `/jobs/new` | Parse job | none |
| `/jobs/[id]` | Tailor resume | No fit yet → "Check fit"; no versions yet → "Tailor a resume" |
| `/resumes/[id]` | Freeze and download PDF | none (frozen: read-only + "Edit as new version") |
| `/profile` | Edit bank | "Import your current resume to fill this in." |
| `/profile/import` | Apply or discard import | "No import in progress." |

- Every screen covers loading, empty, error, success and, wherever AI runs, a **quota-blocked** state (shows the reset time).
- Source trace is a focusable button per bullet that opens a popover, so it works with keyboard and touch.
- Reorder uses move up/down buttons, with drag optional.
- Phone first, WCAG 2.2 AA, and axe is run on the error and blocked states too.
- Strings go through `next-intl` (EN default; ID may fall back to EN in phase 1).

## 8. Limits (owned by plan tasks)

| Limit | Handling | Task |
| --- | --- | --- |
| Vercel request body 4.5 MB *(verify)* | 4 MB cap; Server Action `bodySizeLimit` raised to 4.5 MB | 2.4 |
| Function duration on Hobby *(verify)* | `maxDuration = 60` on AI pages and actions | 1.6 |
| React-PDF on serverless | `serverExternalPackages: ["@react-pdf/renderer"]`, standard fonts only, preview smoke | 4.5, 4.7 |
| Groq strict-schema keywords | Spike before the adapter | 1.3 |
| Neon free-tier branch limit | CI deletes a PR's branch on close | 1.8 |

## 9. Setup steps for Enigma (outside the code)
1. Create the GitHub private repo, the Neon project (free) and the Vercel project (Hobby) with auto-deploy on `main` disabled.
2. Create a Groq API key and turn on Zero Data Retention in Data Controls.
3. Env and secrets go in the password manager, Vercel and GitHub Actions:

   | Where | Variables |
   | --- | --- |
   | App | `DATABASE_URL` (pooled), `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GROQ_API_KEY`, `OWNER_EMAIL` |
   | CI | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`, `NEON_API_KEY`, `NEON_PROJECT_ID` |
   | P3 | `CRON_SECRET`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, `GMAIL_LABEL` (app; the label defaults to `job-alerts`) |

4. **P3 only (Gmail label route, chosen in phase 8; no domain, nothing bought, see §13):**
   1. Create a Google Cloud project and enable the Gmail API.
   2. Configure the OAuth consent screen and create an OAuth client.
   3. Get a refresh token with **only** the scope `https://www.googleapis.com/auth/gmail.readonly`. The app refuses a token with any other or extra scope.
   4. Put the client ID, client secret and refresh token in the password manager and the app host's environment. They are secrets: never commit them or paste them into chat.
   5. In Gmail, create the label `job-alerts` and a filter that applies it to mail from the Glints, JobStreet and LinkedIn alert senders.
   - *To verify:* while the consent screen is in "Testing", Google may expire refresh tokens after 7 days. `gmail.readonly` is a restricted scope, which may bring a warning screen or verification rules.

`ai_calls.feature` grows with each phase: `star_draft`, `questions`, `mock_turn`, `mock_summary`, `lead_extract`, `triage`, `why_answers`, `stt`, `tts`. Each addition is an enum migration.

## 10. Product phases after 1b

Decided in the brainstorm of 2026-11-30:

| Product phase | Contents | Build phases |
| --- | --- | --- |
| **P2: Prep** | STAR bank, likely questions per job, text mock interview with feedback | 6–7 |
| **P3: Intake** | Search preferences, alert-email ingest (Glints, JobStreet, LinkedIn), lead triage, "Send to Shortlist" bookmarklet, remote feeds, ATS company watchlist, daily cron | 8–10 |
| **P4: Apply** | Apply kit: answer bank, drafted "why" answers, copy buttons, `applying` status | 11 |
| **P5: Last** | Voice mock interview; human reviewer share link | 12–13 |

**Dropped (rulings):**
- Indonesian template and photo upload: Enigma applies in English with no photo everywhere.
- Browser-extension autofill: terms-of-service gray zone, fragile, little gain on quick-apply flows.
- Server-side scraping of Glints, JobStreet or LinkedIn: no public APIs, and their terms forbid it.

**Decisions:**

| # | Decision | Why |
| --- | --- | --- |
| D9 | Glints, JobStreet and LinkedIn come in through their **job-alert emails** (forwarded → Cloudflare Email Worker → signed webhook) and the **capture bookmarklet** (page text from Enigma's own browser). Never by server-side scraping. | These are Enigma's main sources, they have no APIs, and their terms rule out scraping. |
| D10 | Automated feeds: Himalayas, RemoteOK, Jobicy; plus Greenhouse, Lever and Ashby boards for companies on a watchlist. Fixed hosts only. | Public, no-key APIs *(terms to verify per source)*. |
| D11 | Background AI (email extraction, triage) uses gpt-oss-20b under three rules. **Day:** background ≤ 40K tokens; interactive may use `190K − background used`. **Minute:** background may hold at most 40% of the TPM window (3,200 tokens) at any time. **Yield:** when a limit blocks it, background **defers** (the item stays queued for the next run) instead of failing. | Cron must never block Enigma mid-application. |
| D12 | Apply kit is a page of copy buttons. No autofill. | See the dropped items. |
| D13 | Text mock first (P2); voice (Groq Whisper + Orpheus) and the reviewer share link are last (P5). | Prove the mock flow's value before adding audio. There is no reviewer yet. |

### 10.1 P2: Prep

**Stories:**
- **S11:** I keep a STAR bank of stories linked to bank items, so answers reuse proven facts. *Acceptance:* AI drafts a story from the selected items; it stays a draft until I approve it; the verifier blocks numbers that don't appear in the source items.
- **S12:** I get likely interview questions for a job, so I prepare for that interview. *Acceptance:* 10–15 questions grouped as behavioral, technical, role or company; each has a "why they'd ask" and links to matching approved stories; gaps from the fit check get their own questions.
- **S13:** I run a text mock interview, so I practise under realistic questions. *Acceptance:* one question at a time with up to 1 follow-up; feedback per answer covering STAR structure, specificity, length, a suggested story and a rewrite hint; a summary at the end; I can save an answer as a STAR draft.

**Data:**

| Table | Columns | Constraints |
| --- | --- | --- |
| `star_stories` | id, owner_id, title, situation, task, action, result, item_ids uuid[], tags text[], status enum(`draft`,`approved`), created_at, updated_at | idx(owner_id, status) |
| `interview_question_sets` | id, owner_id, job_id → jobs restrict, questions jsonb, idempotency_key uuid, ai_call_id, created_at | unique(idempotency_key); the latest set per job wins |
| `mock_sessions` | id, owner_id, job_id → jobs restrict, mode enum(`text`,`voice`), status enum(`active`,`finished`), summary jsonb null, created_at, finished_at | at most one active session per (owner, job): partial unique index |
| `mock_turns` | id, session_id → mock_sessions cascade, seq int, question, is_follow_up bool, answer text null, feedback jsonb null, created_at | unique(session_id, seq) |

**AI calls** (all on 120b, all under the 7,200 per-request budget):

| Feature | Input | Output |
| --- | --- | --- |
| `star_draft` | selected items (aliased) + an optional note from Enigma | `{ title, situation, task, action, result, sources: Alias[] }` (verifier: numbers and entities, as §6.4) |
| `questions` | job summary, requirements, fit gaps, approved story titles (aliased) | `{ questions: [{ text, kind: behavioral\|technical\|role\|company, why, stories: Alias[] }] }` |
| `mock_turn` | job summary, the current question, the answer, the last 2 turns, matching story titles | `{ feedback: { structure: 1-5, specificity: 1-5, length: "short"\|"ok"\|"long", strengths: string[], fixes: string[], suggestedStory: Alias\|null, rewriteHint: string }, followUp: string\|null }` |
| `mock_summary` | all turns' feedback (no full answers) | `{ overall: string, top3Fixes: string[], readiness: "low"\|"medium"\|"high" }` |

The session transcript is never sent whole: only the last 2 turns go in, which keeps each turn under budget. A turn is answered once: a second submit for the same `seq` returns the stored feedback.

### 10.2 P3: Intake

**Stories:**
- **S14:** I set search preferences (target titles, locations, remote OK, minimum salary + currency, exclude keywords), so triage ranks leads my way.
- **S15:** Job-alert emails I forward become leads, so Glints, JobStreet and LinkedIn jobs land in one inbox. *Acceptance:* a forwarded alert with 10 jobs becomes up to 10 leads with title, company, location and link; the same alert twice creates no duplicates.
- **S16:** I see leads ranked by a triage score with a one-line reason, and can dismiss or promote them.
- **S17:** On a job page in my own browser, one click sends the page to Shortlist, so I never copy and paste a full post. *Acceptance:* the capture page shows the source address, title and text length; nothing is saved until I click Save; then the normal parse flow runs and the matching lead (same URL) links to the job.
- **S18:** Remote feeds and my watchlist companies fill the leads inbox daily. *Acceptance:* a feed lead can be promoted without pasting, because the description comes from the feed.

**Architecture:**

```
Glints/JobStreet/LinkedIn alert ─► Enigma's mailbox ─(forward rule)─► alerts@<domain>
  ─► Cloudflare Email Routing ─► Email Worker (postal-mime → {from, subject, messageId, text, html→text})
  ─► POST /api/inbound/email  (HMAC-SHA256 over timestamp + body, ±5 min window, ≤ 512 KB)
  ─► inbound_emails (dedupe messageId) ─► lead_extract (20b) ─► job_leads ─► triage (20b, batched)

Vercel Cron (daily, 01:00 UTC) ─► GET /api/cron/intake (CRON_SECRET)
  ─► job_runs checkpoint ─► feed adapters (Himalayas, RemoteOK, Jobicy, Greenhouse, Lever, Ashby)
  ─► upsert job_leads ─► triage pending leads within the background cap

Bookmarklet on any page ─► window.open(<app>/capture) + postMessage({url, title, text})
  ─► /capture (owner session) shows the payload ─► Save ─► jobs.parse (existing flow)
```

- **Adapters:** `src/features/intake/adapters/<source>.ts` each implement `fetchLeads(cursor) → { leads: LeadInput[], nextCursor }`. Hosts are fixed per adapter, so they don't use `safeFetchText`. They still have a timeout, a size cap and a JSON schema check. Watchlist board tokens must match `^[a-z0-9-]{1,64}$`.
- **Politeness:** Lever at 1 req/s. One fetch per source per run. A `User-Agent` names the app generically.
- **Cron:** idempotent. Leads upsert on unique(owner_id, source, external_id). Each source is checkpointed in `job_runs.cursor`. The run stops at 50 s and continues on the next run.
- **Hobby cron** runs once a day *(verify)*. A "Run now" button in Settings calls the same service.
- **Email Worker:** lives in `workers/email/` with its own `wrangler.toml`. Deploying it is a setup step (Enigma).

**Data:**

| Table | Columns | Constraints |
| --- | --- | --- |
| `search_prefs` | owner_id PK, target_titles text[], locations text[], remote_ok bool, min_salary numeric null, min_salary_currency char(3) null, exclude_keywords text[], updated_at | |
| `inbound_emails` | id, owner_id, message_id, from_address, subject, received_at, text null, status enum(`received`,`extracted`,`ignored`,`failed`), lead_count int, ai_call_id null | unique(owner_id, message_id). `text` is nulled after extraction. |
| `job_leads` | id, owner_id, source enum(`email_glints`,`email_jobstreet`,`email_linkedin`,`email_other`,`himalayas`,`remoteok`,`jobicy`,`greenhouse`,`lever`,`ashby`), external_id, url, title, company null, location null, snippet null, description null, posted_at null, triage_score int null, triage_reason null, status enum(`new`,`dismissed`,`promoted`), job_id null → jobs restrict, inbound_email_id null, created_at | unique(owner_id, source, external_id); idx(owner_id, status, triage_score desc) |
| `watch_companies` | id, owner_id, name, ats enum(`greenhouse`,`lever`,`ashby`), board_token, active bool, created_at | unique(owner_id, ats, board_token) |
| `job_runs` | id, kind enum(`intake`), started_at, finished_at null, status enum(`running`,`done`,`partial`,`failed`), cursor jsonb, stats jsonb | at most one `running` row per kind (partial unique index). A stale lock older than 10 min may be taken over. |

- `external_id` = the source's own job id, or for email leads sha256 of the normalised URL (tracking query params removed).
- `jobs` gains `lead_id null`.

**AI calls** (20b, background cap D11):

| Feature | Input | Output |
| --- | --- | --- |
| `lead_extract` | email subject + text cut to 10K chars | `{ leads: [{ title, company\|null, location\|null, url, snippet\|null }] }`. Code keeps only https URLs whose host matches the sender's known domains (or any https host for `email_other`). |
| `triage` | `search_prefs` + compact skills + up to 20 leads (aliased: title, company, location, snippet ≤ 200 chars) | `{ results: [{ lead: Alias, score: int, reason: string }] }`. Score clamped 0..100; reason ≤ 140 chars. |

**Prompt injection:** email and feed text is untrusted. It only ever reaches schema-constrained calls whose output is data. Nothing it says can trigger an action. URLs are host-checked in code.

### 10.3 P4: Apply kit

**Stories:**
- **S19:** I keep reusable answers (salary expectation, notice period, work authorization, availability, links, custom), so forms take seconds.
- **S20:** For a job, I open an apply kit with the frozen resume PDF, the cover letter PDF, my reusable answers, and drafted "why this company" / "why this role" answers, each with a copy button. An explicit "Start applying" action (allowed only from `saved`) sets `applying`. Just opening the page changes nothing. "I submitted it" sets `applied`.

**Data:**
- `answer_bank` (id, owner_id, key enum(`salary_expectation`,`notice_period`,`work_authorization`,`availability`,`links`,`custom`), label, text, sort_order, updated_at).
- `application_answers` (id, owner_id, job_id → jobs restrict, key enum(`why_company`,`why_role`,`custom`), text, source enum(`ai`,`edited`), ai_call_id null, created_at, updated_at; unique(owner_id, job_id, key) for the non-custom keys).
- `jobs.status` gains `applying`, in its own migration (`ALTER TYPE ... ADD VALUE` is not used in the same transaction).

**AI call** `why_answers` (120b):
- Input: the job text summary and company info from the post, the relevant items (aliased), and the profile summary.
- Output: `{ whyCompany: { text, sources: Alias[] }, whyRole: { text, sources: Alias[] } }`.
- The verifier's allowed sources = the bank + the job text, so company facts must come from the post.

**Copy buttons:** use the Clipboard API, with a select-all fallback and an announced "Copied" status.

### 10.4 P5: Voice mock and reviewer share link

**Voice (S21):** in a mock session, I can answer by voice and hear each question.
- The browser records with `MediaRecorder` (webm/opus), capped at 120 s and ≤ 4 MB.
- `POST /api/mock/[sessionId]/audio` transcribes the recording through Groq Whisper. The audio is never stored.
- The transcript is shown editable, then goes into the same `mock_turn` flow.
- Question audio is made with Groq Orpheus TTS, streamed and not stored. If that fails, the question shows as text.
- Audio has its own quota counters (seconds/day per model) *(Groq audio limits to verify in a spike)*.
- **Mic states:** prompt, denied (with how to re-enable), unsupported browser, recording, uploading, transcribing, error.

**Reviewer share link (S22, S23):**
- I create an expiring link to a frozen resume version. A reviewer with no account sees only that version and leaves comments per section. Their review appears next to the AI critic.
- I can revoke a link at any time.
- `share_links` (id, owner_id, resume_version_id → resume_versions restrict, token_hash, label, show_contact bool default false, expires_at, revoked_at null, created_at):
  - The token is 32 random bytes in base64url, and only its sha256 is stored. Expiry defaults to 14 days.
- `comments` (id, owner_id, review_id → reviews cascade, section, target_ref null, text, created_at).
- `reviews` rows with `type = human` and `reviewer_name`.
- `/r/[token]` is public: `noindex`, `Referrer-Policy: no-referrer`, and no job, salary, other versions or contact data unless `show_contact`. Expired, revoked and unknown tokens all return the same 404. Submitting is rate-limited (DB) and capped at 50 comments per review.

## 11. Design system (design-ui)

**Direction:** a calm daily working tool. One focal point per screen and one accent. Hover-only motion that respects `prefers-reduced-motion`.

**Tokens** (in `src/app/globals.css` `@theme`; components use only these):

| Token group | Values |
| --- | --- |
| Colour | neutral scale (zinc family) for surfaces, borders and text; **one accent** (teal family) for the main action, focus ring and selected state; semantic `success`, `warning`, `danger`, each paired with an icon and a label (never colour alone); light + dark, all text ≥ 4.5:1 and controls ≥ 3:1 checked in both themes |
| Type | system font stack; scale 12 / 14 / 16 / 20 / 24 / 30; body 14 in dense tables and 16 in reading views; tabular numbers for scores and money |
| Space | 4 px base: 4, 8, 12, 16, 24, 32, 48 |
| Radius | one family: 6 (controls), 10 (cards and panels) |
| Elevation | border first; one shadow level for popovers and dialogs only |

**Components:** shadcn (Base UI) first: Button, Input, Textarea, Select, Table, Tabs, Dialog, Popover, Toast, Badge, Skeleton, DropdownMenu. App components are added only with two uses:
- `ScoreBadge` (number + label + icon)
- `QuotaMeter`
- `CopyField`
- `EmptyState` (sentence + one action)
- `BlockedState` (reason + reset time)
- `SourceTrace` (button + popover)

**Layout:** a top bar with the app name, nav and `QuotaMeter`. On phones the nav collapses into a menu, and the quota shows as a compact number. Content max width is 1100 px; reading views are 720 px. Tables become stacked rows on phones. Nothing scrolls sideways.

**Screen map (all phases):**

| Area | Routes | Phase |
| --- | --- | --- |
| Auth | `/sign-in` | 1a |
| Jobs | `/jobs`, `/jobs/new`, `/jobs/[id]` (tabs: Overview · Fit · Resumes · Prep · Apply) | 1a, tabs added per phase |
| Resumes and letters | `/resumes/[id]`, `/cover-letters/[id]` | 1a, 1b |
| Profile | `/profile`, `/profile/import` | 1a |
| Prep | `/prep/stories`, `/jobs/[id]/prep` (tab), `/jobs/[id]/mock` | P2 |
| Leads | `/leads`, `/capture` | P3 |
| Settings | `/settings` (tabs: Preferences · Answers · Watchlist · Quota · Share links) | P3–P5 |
| Public | `/r/[token]` | P5 |

**States per screen:** loading (skeleton matching the final layout), empty (one sentence + one action), error (what happened + what to do + retry), success, and wherever AI runs, blocked (reason + reset time in WIB). Long AI calls show a step label ("Reading the post…", "Checking fit…"), not a spinner alone.

**Copy:** plain and specific, no hype, no emoji, no exclamation marks. Errors name the next step. Every string goes through `next-intl`.

**Extra states from the plan check:**

| Screen | States |
| --- | --- |
| Leads | untriaged, failed/ignored emails with retry |
| `/capture` | waiting for payload, malformed payload, signed out (payload kept in `sessionStorage` across sign-in) |
| Mock | no question set yet, resume the active session, abandoned |
| Apply kit | no saved answers, no drafted answers, no frozen resume |
| Settings | Quota tab (per-model usage today, background share, reset time) |

**Accessibility:** WCAG 2.2 AA as build rules (rotor `design-ui`). Axe runs on every route in its default, empty, error and blocked states. Keyboard paths are tested for reorder, source trace, copy buttons, mock-interview answering and the capture Save.

## 12. Plan-check rulings for P2–P5 (2026-11-30)

These override anything above that conflicts with them.

**Quota and AI**
- Background quota follows D11 (day formula, 40% minute ceiling, yield/defer). Tests cover two cases: interactive is allowed while background holds the minute window, and background priority inside one window.
- `ai_calls.target_id` + `status = pending` is the claim. A second call for the same feature and target while one is pending returns the pending result, not a new call.
- Verifier source rules:
  - Numbers and claims about Enigma come only from the bank.
  - Job text is a source for company facts only (`why_answers`).
  - For a STAR draft saved from a mock answer, the sources are the answer text plus the selected bank items.
- Mock answers are capped at 3,000 chars. `mock_summary` uses only the last 20 turns' `fixes` and scores, so it stays under budget.

**Email intake**
- The Email Worker rejects mail whose **envelope sender** isn't Enigma's forwarding address. The sender-to-source mapping reads the original `From` header, which Gmail keeps when forwarding *(verify)*. `inbound_emails` records `envelope_from` and `sender_verified`.
- The webhook stores the email and returns 202. Extraction runs in `after()` *(verify on Vercel)*. Emails left in `received` or `failed` are retried by the cron and by "Run now".
- **Links are extracted in code**, not by the AI. They're aliased `l1..ln` for `lead_extract`, unwrapped from known click-tracker redirects only when the target is in the URL itself, and otherwise kept as-is with their real host shown. Long alerts are split into 8K-char chunks instead of being cut. Tests use real forwarded samples (anonymised; Enigma provides 2–3 per source).
- Feed and email URLs: https only, host checked in the adapter, `redirect: "manual"`, rendered as text links with `rel="noopener noreferrer"`.

**Auth and secrets**
- Public routes (`/api/inbound/email`, `/api/cron/intake`, `/r/[token]`, `/api/health`) are on an explicit allowlist in the auth sweep, each with its own required mechanism (HMAC, cron secret, share token, none). Secrets are compared in constant time.
- Tests cover missing, malformed, past and future signatures and timestamps.
- Cron resolves the owner from `OWNER_EMAIL`.

**Schema**
- `mock_turns` gains `owner_id` and `status` (`pending`, `answered`). The turn is claimed before the AI call.
- `mock_sessions` gains `question_set_id` (the script is fixed for the session) and status `abandoned`. Starting a new session on a job with an active one offers resume or abandon.
- `star_stories.item_ids` is replaced by the join table `star_story_items(story_id → cascade, item_id → profile_items cascade)`.
- Only `job_leads.job_id` links a lead to a job; `jobs.lead_id` is dropped.
- `job_runs` gains `owner_id`. Taking over a stale lock is one atomic `UPDATE … WHERE status='running' AND started_at < now() - 10 min`.
- `answer_bank` gets a partial unique index on (owner_id, key) where key ≠ `custom`.
- "Share links only for frozen versions" is enforced in the service plus a trigger, not a CHECK.
- `ai_calls` gains `audio_seconds null` in P5.

**Storage**
- Leads are pre-filtered in code against `search_prefs` (exclude keywords, location and remote rules) before triage.
- Pruning: dismissed leads older than 30 days and untouched `new` leads older than 60 days are deleted. Promoted leads keep their row, but their `description` is cleared. This keeps Neon's free-tier storage safe *(verify its size)*.

**Capture**
- The bookmarklet opens `/capture`, waits for a `ready` message, then posts. `/capture` accepts only `event.source === window.opener` and a valid payload shape.
- If the job site's COOP header cuts `window.opener` *(verify on Glints, JobStreet, LinkedIn)*, it falls back to the selection, or the first 6K chars, in the URL **fragment**. The fragment never reaches the server.
- The bookmarklet is installed from a Settings page that sets the `javascript:` href through a ref, because React blocks `javascript:` hrefs.

**Cron**
- Hobby cron fires once a day, somewhere within the scheduled hour *(verify)*. "Run now" covers urgent needs. "One fetch per source per run" means one fetch per feed and one per watchlist company.

**Audio (P5)**
- Duration = the client-reported value, checked against Whisper's returned duration. Both must be ≤ 120 s.
- Upload sniffing accepts webm, ogg and mp4 (`ftyp`), so Safari works.
- The TTS route takes the question text from the DB by turn id, never from the client.

**Share link (P5)**
- Caps are per link: 3 reviews and 50 comments in total. Names are ≤ 80 chars and comments ≤ 2,000.
- `Cache-Control: no-store`.
- The payload strips `sourceItemId` and `sourceBulletIds`.

**Apply**
- "Start applying" is an explicit action, allowed only from `saved`.

## 13. Phase 8 as built (2026-12-05)

Overrides §10.2 and §12 where they differ.

**Transport**
- No domain, so no Cloudflare Email Routing, no Email Worker, no `/api/inbound/email` and no `INBOUND_EMAIL_SECRET`. The app reads one Gmail label over the Gmail REST API with `fetch`, read-only (§9 step 4).
- Everything after fetching goes through `ingestEmail(db, ownerId, IncomingMail)`, so a webhook can be added later.
- Fixed Google hosts, redirects refused, 10 s timeout, 2 MB response cap, label only (never the whole mailbox), mail of the last 30 days, at most 20 new messages per sync.
- Nothing triggers a sync yet. Phase 10 calls `getMailSource`, `syncMailbox` and `retryEmails`.
- Tested against mocks only. Gmail has not been called for real.

**Sender trust**
- `message_id` is the Gmail message id. `envelope_from` comes from `Return-Path`.
- `sender_verified` comes from Gmail's own DMARC result: the first `Authentication-Results` header, from `mx.google.com`, aligned with `From`.
- Only verified senders on `glints.com`, `jobstreet.com`, `jobstreet.co.id` and `linkedin.com` are read. Anything else is stored as `ignored` with no text. This replaces the "any https host for `email_other`" rule in §10.2, and Enigma has not confirmed it. The domain list is not verified against real alerts.

**Extraction**
- Caps: 512 KB per mail body, 100,000 characters of text, 500 links.
- Chunks are at most 4,500 characters and 15 links, not 8K, so one request fits the background minute ceiling.
- The model answers with a link alias, title, company and location. It returns no address and no snippet.
- Links must be https. There is no per-source host filter. Only the Google `/url` and LinkedIn `/redir/redirect` trackers are unwrapped.
- Background priority comes from the feature's config.
- An unusable answer counts as a try, three tries per chunk. A limit, a running twin or an upstream outage uses none.

**Data**
- `inbound_emails` also has `envelope_from`, `sender_verified`, `source`, `links`, `attempts` and `next_chunk`.

**Not verified**
- No real alert samples were provided. All mail fixtures are synthetic, so reading real Glints, JobStreet and LinkedIn alerts is unproven (task 8.6).

## 14. Phase 9 as built (2026-12-05)

Overrides §10.2, §11 and §12 where they differ.

**Ranking**
- The code filter is computed when the inbox is shown or ranked and is never stored, so a preference change applies to leads already there. A filtered lead stays in the list, unranked, with the reason.
- Excluded keywords match whole words. With locations set, a lead passes when it names one, or says remote and remote is fine. A lead with no location passes.
- One `triage` call takes 10 leads (not 20), newest first, so it fits the background minute ceiling. Until phase 10 the only trigger is "Rank new leads".

**Inbox**
- Mail waiting or failed has "Read now", which starts its three tries again. Mail set aside is listed and cannot be retried.
- Changing the preferences drops the scores of new leads, so the next ranking redoes them.
- A long alert may take several "Read now" presses a minute apart; the screen says what was read.
- `safeFetchText` refuses LinkedIn (and lnkd.in), Glints and JobStreet addresses, also as a redirect (D9).
- "Save as job" asks for the post text. The lead's address is stored as the job's source and never requested.
- Saving any job with an address links the unsaved leads for the same posting. LinkedIn addresses match by job number; elsewhere only tracking parameters, the fragment and a trailing slash are ignored.

**Capture**
- `/capture` is public and outside the app shell, so a signed-out browser can receive and keep the page. It reads no data; saving is an `ownerAction`. It cannot be framed.
- A posted page must come from the opener, and its address must be on the sender's origin. The first answer is the only one taken. The `#` fallback is labelled unchecked.
- The capture is kept in `sessionStorage` for 30 minutes at most, until saved or discarded.
- If no `ready` arrives within 8 seconds, or the window is blocked, the bookmark shows a button on the job page that opens the `#` fallback.
- An address from the `#` fallback links no lead unless the person ticks that they were on that site.
- A job keeps 20,000 characters, so a longer capture is cut and the screen says so.

**Not verified**
- The bookmark on the real Glints, JobStreet and LinkedIn pages (COOP, CSP, text quality).

## 15. Phase 10 as built (2026-12-05)

Overrides §10.2 and §12 where they differ.

**Sources**
- Feed code is in `src/features/intake/feeds/` (not `adapters/`, which the AI adapter import guard owns). A source returns a list; there is no per-source cursor. Each run reads the newest page: 20 jobs from Himalayas, 100 from Jobicy, the whole answer from Remote OK and from each company board.
- Terms read on this date: Himalayas, Remote OK and Jobicy allow this use with attribution and a link back; the inbox names and links them. Greenhouse, Lever and Ashby publish no terms for these APIs that were found; nothing read forbids this use.
- Links must be https and on the source's own host. Exception: a Greenhouse posting may be on any https host, because companies serve postings from their own careers sites.
- At most 200 postings per source per run, those the preferences keep first. A source asked within the last hour is not asked again.
- The watchlist holds 30 companies. `watch_companies` also has `eu` (Lever's EU host). `job_leads` also has `expires_at` and `last_seen_at`.

**Run**
- Order: mail, feeds and boards (longest unasked first), pruning, then one mail-reading pass and one ranking batch of 10, alternating which goes first. So a daily run ranks at most 10 leads; more are ranked from Leads.
- No source starts after 40 s and no AI work after 30 s. AI work still going at 50 s is left behind.
- The cursor's finished list is used only when a run takes over from a dead one that asked a source within the last hour.

**Pruning**
- Closed postings go at once. Dismissed (30 days) and untouched (60 days) leads go only when no source has listed them for 7 days. Dismissed leads older than 30 days lose their text. A saved lead keeps its row without the text, and a source cannot change its link.

**Cron**
- `GET /api/cron/intake` with `Authorization: Bearer <CRON_SECRET>` (at least 32 characters), daily at 01:17 UTC.
- `FEEDS_PROVIDER=fake` serves invented postings (E2E and previews).

## 16. Phase 11 as built (2026-12-05)

Overrides §10.3 and §12 where they differ.

**Apply kit**
- Job tab `/jobs/[id]/apply`. Opening it only reads. It offers the newest frozen resume and cover letter as PDFs.
- "Start applying" moves a job to `applying` from `saved` only. "I submitted it" moves `saved` or `applying` to `applied`. The app never submits an application.
- The status control on Overview offers `applying` only while a job is `saved` or `applying`.
- Copy buttons use the Clipboard API; if it fails the text is selected.
- Saved answers are managed at `/settings/answers`: one per fixed kind, any number of custom ones, 50 in total.

**Drafted answers**
- `why_answers` writes both answers in one call. The AI sees the entries the last fit check found relevant (else all), the profile headline and summary, and the first 4,000 characters of the post. No contact details.
- No idempotency key: the pending-call claim on the job stops a double run. Drafting again replaces both rows; an edited answer is replaced only after a confirm.
- Only `why_company` and `why_role` are written or shown; the `custom` kind of `application_answers` has no screen yet.
- Warnings are not stored; each read checks the answer against the profile and post as they are then. An answer with an error cannot be copied.

**Check for the answers** (`src/lib/verify/why.ts`)
- A sentence is about the company when it opens with the company, "You", "Your", "They", "Their" or "the ... role/team/company/post", and names no writer (first person, the profile's name, "applicant", "candidate"). A sentence naming a length of experience also has to say it is asked for, with no second clause.
- Company sentences are backed by the post and job title only. Every other sentence is backed by the profile only: the cited sources when the AI wrote it, the whole profile for the person's edit.
- Limits: it is pattern based. A later sentence can point back at a company figure ("That is what Ana brings"); a company claim with no figure or capitalised term is not flagged; "5 years React" without "of" in a company sentence is read as a company fact; "Acme has operated for 5 years of growth" is refused.

## 17. Phase 13 as built (2026-12-05)

Overrides §10.4, §11 and §12 where they differ.

**Links**
- Made on a frozen resume page or under Settings, "Share links". A label is required and only the owner sees it. Every link expires after 14 days.
- Only the sha256 of the token is stored, so the address is shown once, when the link is made. There is no "copy" for an existing link (the design canvas drew one).
- The frozen-only and same-owner rule is a trigger on `share_links`. `share_links` also has `submit_window_at` and `submit_count`; `reviews` gains `share_link_id`, and a `human` review needs it and a name.

**Reviewer page `/r/[token]`**
- Public, outside the app shell, excluded from the sign-in redirect, and on the sweep's public-page list.
- Shows the name, headline, summary, entries and skills. Email, phone, header location and links appear only when the link was made with contact details, and links are plain text. Entry locations are part of the entries.
- `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, no framing.
- Unknown, malformed, expired and revoked tokens get the same 404.
- A reviewer does not see other people's comments.

**Submitting**
- One public Server Action, listed in `PUBLIC_ACTIONS` of the sweep. Everything else stays `ownerAction`.
- A comment is about the whole resume or one of its sections; `comments.target_ref` is not used.
- Per link: 3 reviews, 50 comments, and 5 submit attempts in 10 minutes. Only well-formed attempts on a working link are counted. Name up to 80 characters, comment up to 2,000.
- A human review has no score and an empty summary.
- Comments keep the order the reviewer added them. Control and text-direction characters are dropped.
- The owner cannot delete a review, and revoking a link does not hide what came through it. A submit whose answer is lost can be sent again and is then stored twice.
- If the page fails it shows an error state with "Try again" and says nothing about the cause.

## 18. Phase 12 as built (2026-12-06)

Later sections override earlier ones. This one overrides §10.4 and the "Audio (P5)" bullets of §12 where they differ.

- **Upload route** `POST /api/mock/[sessionId]/audio`: the body is the recording itself and the header `x-audio-seconds` is the length the browser measured (not multipart). Owner-only and for an active session (another owner's or an unknown session is 404, a finished one 409). Order of refusals: length header missing or malformed (400), over 120 s (422), body over 4 MB (413, read with a byte cap, so a body that lies about its length still stops at the cap), empty (400), not webm, ogg or mp4 by its first bytes (415, the client's type and name are never used), larger than its length allows (422: at most 32,000 bytes per claimed second plus 32 KB). Audio stays in memory for the request and is never written to disk or the database; `ai_calls` keeps only the length.
- **Length:** the browser stops at 110 s. Quota is reserved on the claimed seconds. Whisper's measured length replaces it afterwards and must also be at most 120 s; if Whisper reports none, 120 s is recorded. Known limit: a crafted low-bitrate file that claims more seconds than it holds is billed after the call, not before. Only the signed-in owner can send one.
- **Speech route** `POST /api/mock/[sessionId]/tts`: JSON body `{ seq }`, content type must be JSON (415 otherwise). The question has no turn row until it is answered, so it is named by the session and its number in the session, not by turn id; the server loads the words from its own database (an asked question may be heard again, a number not reached yet is 404). Any other field, text included, is dropped. A question over 200 characters is not spoken (422) and the screen hides the Hear button for it. Failure answers with JSON and the question stays on screen as text.
- **Quota:** `ai_calls.audio_seconds` (non-negative) and features `stt` and `tts` (migration `ai_calls_audio`). Audio is counted per model in seconds per day and per hour and in requests per day and per minute, under the same per-model advisory lock and pending claim as text. Limits are in `AUDIO_LIMITS`; most are recalled, not seen live (see its comment).
- **Client:** `AudioClient` (`transcribe`, `speak`) is separate from the text `AiClient`; `getAiClient()` returns both. Provider adapters' audio methods are optional. The transcript is added after what is already in the answer box and the person edits and sends it as a typed answer. `mock_sessions.mode` is not changed by voice.
- **Not verified live:** Orpheus (Groq answers `model_terms_required` until an admin accepts the terms in the console), Whisper limits other than 2,000 requests per day, every container but WAV, a real microphone and Safari.
