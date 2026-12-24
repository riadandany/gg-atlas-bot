# ATLAS Website — Architecture & Design

## Overview
ATLAS is an Arabic-first Discord bot site built on Vite, React, TypeScript, Express, Supabase, and the existing Three.js point-cloud/liquid interaction. Its four-scene parallax homepage and original mascot artwork remain the visual signature. User-facing copy is HTML for accessibility and RTL; the assistant does not replace the external bot's Runtime.

## Visual system
- **Identity:** premium white, black, and gold, with restrained warm metallic accents and legible contrast. Current colors are the source of truth; older navy/cyan palette notes are superseded.
- **Motion:** retain the existing layered parallax, point cloud and liquid interaction. Public feature/subscription pages can use CSS perspective, orbital art, and gentle hover depth without new heavyweight dependencies.
- **Accessibility:** readable Arabic/RTL, keyboard-visible focus, responsive behavior, and reduced-motion alternatives. Motion is decorative, never required to understand plan details or operate controls.
- **Orbital reference:** local `client/public/media/atlas/subscription-orbit.jpg`, gathered from the image-search result “A golden globe is surrounded by abstract rings — Free Photo on Unsplash” (search CDN URL: https://files.manuscdn.com/search-media/310519664089503831/9zJOmY5pq8Qotq8FudizQn/mFRGYdpRQSNz4goWEjNPGU.jpg). The website serves the local copy, not that CDN.

## Routes and data flow
- `/`: homepage parallax, Discord OAuth, navigation and dynamic plan teaser.
- `/features`: confirmed website/control capabilities with a clear boundary around unverified external bot execution.
- `/subscriptions`: active plan records from `/api/atlas/public/plans`, showing scope/price/description/entitlements as stored; checkout remains unavailable. Account-plan redemption opens an accessible modal over the plans view; `/redeem` redirects to that same in-page flow. Poster is user-scoped and its event automation requires the external bot developer's runtime integration.
- `/dashboard`: Discord OAuth session, user's guild list and Poster status. The last successful guild list is cached in `sessionStorage` under a Supabase-user-scoped key (seven-day bound). It is display-only/stale on outage; every server route independently validates Discord membership/role and current bot presence.
- `/dashboard/servers/:guildId`: requires a fresh owner/Administrator check and an actual bot-presence confirmation; controls remain “قيد التطوير”.
- `/admin`: protected admin interface, roles, permissions, settings, features, subscriptions, codes, users and site notifications. Desktop uses a sidebar; mobile uses a drawer. Feature create/edit uses an in-app form; plan descriptions are stored in `atlas_subscription_plans.description` and displayed on public plan cards. Entitlement keys remain string arrays and are edited as removable chips.

## Discord/API resilience and security
- `server/_core/atlasApi.ts` performs server-side Supabase and Discord checks. Guild-list fetching is coalesced only while the same OAuth-token digest is in-flight, with at most one short retry for selected transient Discord statuses. Persistent failures surface sanitized status/attempt values; neither provider tokens nor raw upstream payloads are logged or returned.
- Stale guild cards are a continuity affordance only. Server-side endpoints remain the authorization boundary and fail closed if identity, role, bot presence, or required database state cannot be verified.
- Bot Gateway online/idle/DND status is not inferable from the website's one-shot REST presence checks. The external bot code or authenticated Runtime API is required for actual status/name/avatar controls; no fake controls are exposed.
- Admin secrets remain server-side. Passwords are scrypt-hashed, cookies are HttpOnly and signed, writes verify permissions, and audit entries exclude credentials.

## Project layout
- `client/src/pages/Home.tsx`: homepage parallax and Discord OAuth.
- `client/src/pages/Features.tsx`, `Subscriptions.tsx`: public capabilities/plans.
- `client/src/pages/Dashboard.tsx`: account dashboard and redemption modal/auth state; `/redeem` routes back to the subscriptions view.
- `client/src/lib/atlasGuildCache.ts`: display-only guild session cache.
- `client/src/pages/AtlasAdmin.tsx`, `client/src/styles/admin.css`: admin portal and responsive styling.
- `client/src/lib/atlasAuth.ts`: client session/request helpers and clear upstream error mapping.
- `server/_core/atlasApi.ts`: API routes, Discord identity/permission checks, bot-presence gate, plans, admin and user operations.
- `supabase/atlas_plan_descriptions_migration.sql`: additive `description` column for admin-editable/public subscription-plan copy.
- `api/atlas.ts`, `vercel.json`: Vercel adapter and SPA/API routing.
- `supabase/supabase_schema.sql` and migrations: database schema/policies. This change does not require a schema change unless validation discovers otherwise.

## Deployment
The production repository is `riadandany/gg-atlas-bot`. Authorized changes are pushed to GitHub `main`; Vercel deploys that branch. Each release is checked with local type/test/build gates and the deployed health endpoint. No separate Webdev project is the source of production truth.

## Release notes — 2026-12-22
- Home parallax scene opacity is based on the corresponding chapter element's viewport position, so later sections do not prematurely hide scenes.
- `/` includes `client/public/media/atlas/atlas-ad.mp4` and a poster, rendered with controls, `playsInline`, and metadata-only preload; no autoplay.
- Admin ban mutation requires a reason and persists it in the existing `ban_reason` column. `/dashboard` checks the protected profile route and shows an account-ban state with reason/logout on denial.
- Admin local reset restores last-loaded snapshots only; no database writes occur. Dirty logout requires an explicit discard confirmation. Partial successful plan writes are still represented in per-plan API calls and should be followed by refresh after any reported failure.
- Rate-limit buckets renew their start time after the ten-minute window; the limiter remains process-local, not distributed across serverless instances.

## Release notes — 2026-12-24
- `/subscriptions` includes an overlay code-redemption flow and accessible animated success result; `/redeem` routes back to the plans view.
- Plan descriptions are provided from the database through public/admin plan routes and can be edited in the admin. The migration is additive and must be applied to Supabase before deployment of the corresponding API code.
- Public subpage navigation uses a restrained iOS-like frosted-glass treatment.
