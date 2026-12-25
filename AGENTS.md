# Repository Guidelines

## Project Structure & Module Organization

Kobunlog is a multi-user blog for writing in classical Japanese. The current implementation uses dependency-free Node.js ES Modules, HTML and CSS in `server/`, `prototypes/vertical/`, and `api/`. Supabase SQL is in `supabase/migrations/`, and tests use `node:test` in `tests/*.test.js`.

Read `AGENT.md` before contributing. It distinguishes agreed requirements from proposals and unresolved decisions. Next.js/React and TypeScript remain the intended course-aligned stack; migration is not complete. Current publication rules and verification are in `docs/design/publication-staging.md`. User-operated deployment steps are in `docs/staging-guide.md`.

## Build, Test, and Development Commands

`npm run dev` starts the local server and reads `.env.local`. `npm test` runs the tests, `npm run check` checks JavaScript syntax, `npm run build` creates the five-file public artifact plus allowlisted reaction PNGs, and `npm run verify-public` checks its allowlist and secret values. Use Node.js 26.x (latest patch) and npm. No linter, formatter or TypeScript checks are configured.

When application setup is authorized, document the selected package manager and actual scripts in the README. Provide commands for local development, linting, type checking, tests, and production builds alongside their required environment configuration.

## Coding Style & Naming Conventions

JavaScript uses two-space indentation and ES Modules. No formatter or linter is configured. When introducing TypeScript, configure formatting and linting explicitly and use consistent conventions across related modules.

For documentation, use descriptive Markdown headings, concise explanations, and lowercase hyphenated filenames, following proposed paths such as `implementation-plan.md`. Record decisions, unresolved questions, evidence, and verification methods separately. Do not turn tentative thresholds or external API assumptions into requirements.

## Testing Guidelines

Tests use `node:test`, descriptive Japanese test names and `*.test.js` filenames; no coverage threshold is set. Prioritize meaningful tests for Markdown/custom syntax, authorization, publication decisions, API failures, and preservation of draft text.

Cover `%%modern Japanese%%` parsing and directly adjacent segments. Preserve the agreed allowance for whitespace-separated segments. Choose and document test naming conventions when introducing a runner.

Verify vertical writing on desktop and mobile, keyboard operation, Japanese IME input, long text, and 200% zoom. Report untested behavior explicitly.

## Commit & Pull Request Guidelines

Git history is unavailable in this checkout, so no existing commit convention can be verified. Use concise, imperative commit subjects and keep changes focused.

Pull requests should explain the change, relevant design decisions, validation performed, and remaining limitations. Link issues when available; include desktop and mobile screenshots for UI changes.

## Security & Scope

Keep external API secrets server-side and out of committed files. Enforce ownership and publication validation on the server. Follow the visual rules in `AGENT.md` sections 14–16, and do not add unrelated features or initiate deployment from design proposals alone.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
