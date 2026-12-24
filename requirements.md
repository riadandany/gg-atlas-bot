# ATLAS Website — Requirements

## Product identity and design
- Arabic-first public ATLAS Bot experience (`lang="ar"`, RTL), using the owner's original logo/art and the current white, gold, and black identity. Keep the existing motion/Three.js scenes; retain responsive layouts, high contrast, keyboard focus, and `prefers-reduced-motion` support.
- Use only confirmed product/runtime facts. Do not invent bot commands, member counts, online status, feature execution, or Discord post automation. The bot's runtime is maintained by an external developer and is not in this repository.
- Preserve the owner-provided Discord invitation. The public server dashboard remains clearly marked “قيد التطوير” where server controls are not implemented.

## Public routes and content
- Home page keeps the original editorial/parallax experience and offers clear routes to `/features` and `/subscriptions`, with a concise dynamic plan preview sourced from the public plans API.
- `/features` explains confirmed website/control capabilities separately from functions that require the external bot runtime. Do not claim unverified bot-side services are active.
- `/subscriptions` reads only active records from `GET /api/atlas/public/plans`; do not hard-code prices. Show each plan's scope, editable description and entitlements accurately. Checkout/payment is not implemented; never imply a paid plan can be purchased online. Starting a user-plan upgrade opens an accessible in-page redemption dialog; `/redeem` remains a compatibility route that opens the same dialog over subscriptions. Codes apply only to eligible account-scoped user plans. Poster is user-scoped and must not be treated as a paid gift plan; its automatic Discord event feed depends on the external bot integration.
- Keep the current black/gold/white brand, RTL, responsive layout, usable reduced-motion experience, and non-blocking 3D orbit animation on public pages.

## User dashboard and Discord
- List the signed-in user's Discord guilds, distinguish owners/Discord Administrators from members, and show actual ATLAS presence only when the bot API confirms it. Opening a guild remains gated by fresh server-side checks for Discord membership, manage permission, and bot presence; a cached UI snapshot never grants authorization.
- Persist the last successful guild list per Supabase account in tab-scoped storage so route navigation/reload or a transient outage does not erase it. Keep stale entries clearly marked and show a useful retry/error; never represent a failed fetch as an empty account.
- Reduce duplicate concurrent guild-list calls and retry a bounded number of transient Discord failures. Log only sanitized upstream status/attempt metadata; never log credentials, OAuth tokens, user identifiers, guild names, or raw upstream bodies.

## Admin and security
- `/admin` is a private portal with server-verified login, HttpOnly cookies, rate limiting, hashed passwords, forced bootstrap password change, session expiry/logout, roles and permissions, site settings, feature/plan administration, users, notifications, audit. Feature create/edit uses an explicit form (not browser prompts); subscription plans support a description and clear entitlement-list editing. Keep the mobile navigation and forms legible and preserve confirmation/unsaved-change protection.
- Never expose secrets or plaintext credentials to the client. Don't add controls that pretend to alter Discord bot Gateway status. Presence/name/avatar changes require the external bot Runtime API/code.
- Supabase writes use server-only `SUPABASE_SERVICE_ROLE_KEY`; public reads are limited to explicit active/public fields and RLS.
- No SQL migration is needed unless code inspection proves a missing schema requirement; do not run a migration speculatively.

## Runtime, validation, and deployment
- Preserve the Vite + React + TypeScript + Express/Three.js stack and Vercel API routing. Run `pnpm check`, the impacted Vitest suites, and production build before release.
- The owner has authorized code updates to the specified GitHub repository's `main`; Vercel deploys automatically from that branch. Verify the resulting deployment and health endpoint; report any outside integration still required.
- Do not claim Supabase write behavior, payment, bot runtime, or Discord OAuth success unless independently verified against the owner's configured services.

## Change set — 2026-12-22
- Homepage scene opacity is now computed from each scene section's own viewport progress rather than total document height.
- The supplied ATLAS promo is served as an accessible, user-controlled MP4 video (no autoplay) with a poster image.
- The dashboard presents a dedicated banned-account message with the recorded reason and a logout action; ban writes require a non-empty reason, capped by the existing server validation.
- The admin unsaved-changes bar offers a confirmed local reset to last-loaded/saved values. Logout with dirty settings/plans asks before discarding; cancelling leaves the editor open.
- Admin login throttle windows reset after ten minutes. Subscription cards clarify scope and that listed prices do not imply online checkout.

## Change set — 2026-12-24
- Open gift-code redemption in a modal over the subscriptions page, with an animated success state, close control, and explicit Done action; keep direct `/redeem` links compatible.
- Add persistent plan descriptions and improve administration of features and entitlement lists. Schema changes are additive; the production database must run the new migration before the plan-description API is used.
- Use a restrained frosted-glass treatment on the public navigation, maintaining contrast, RTL, keyboard operation, and reduced-motion support.
