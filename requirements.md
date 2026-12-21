# ATLAS Website — Requirements

## Product and identity
- Replace the public-facing Kin brand and copy with the Arabic-first ATLAS Bot identity. Keep `lang="ar"` and `dir="rtl"`; support later localization without changing the Arabic launch.
- Use the owner-provided ATLAS logo and original assets as supplied, preserving aspect ratio and never treating the checkerboard preview as transparent. Palette: deep navy, cobalt, sky-cyan, white; premium restrained glass, responsive layouts, high contrast, reduced motion.
- Build an interactive multi-layer parallax website using Nano Banana 3 transparent imagery. Preserve the existing Three.js point-cloud and liquid motion engine, and retain graceful WebGL/reduced-motion/mobile fallbacks.
- Use only confirmed bot facts. Use the supplied bot invite exactly. Do not invent the community-server invite, member counts, command lists, or live status. The public bot dashboard remains marked “قيد التطوير”.

## Website behavior
- Home page: glass navigation, original logo and brand, Arabic hero, invitation action, product/community chapters, invite finale, footer. Discord OAuth goes through Supabase Auth and shows clear errors when the provider is not configured.
- `/admin` is distinct from the public bot dashboard. The private admin portal uses server-verified login, HttpOnly cookies, rate limiting, hashed passwords, forced bootstrap password change, logout/session expiry, multi-admin roles/permissions, site settings, feature CRUD/toggle/order, and an audit trail. No secrets or plaintext credentials enter the client bundle.
- Settings/features are read publicly only through explicit public fields/RLS. Admin writes occur through server routes using `SUPABASE_SERVICE_ROLE_KEY` only on the server.

## Supabase
- Provide `supabase/supabase_schema.sql` for `site_settings`, `features`, `admin_users`, and `audit_logs`, safe for reruns and not destructive.
- RLS is enabled on all tables; public reads are limited to public settings and active features; no public admin/audit access or writes. The server verifies permissions for every admin request.
- First admin bootstrap uses protected environment values, stores a password hash, and forces a new password at first login. Never store or ship bootstrap credentials in source/archive.

## Runtime, tests and launch
- Preserve the existing Vite + React + TypeScript + Express/Three.js stack to avoid replacing the working motion engine; provide Vercel-compatible API routing and a static frontend build.
- Provide `.env.example`, setup instructions, original asset copies, and a package-ready ZIP including this brief.
- Verify typecheck, production build, web accessibility/responsiveness, live Preview, auth/migration state. Do not claim Supabase write tests or Discord OAuth success until the owner's configured project/provider accepts them.
- Never publish automatically; the site stays private/unpublished until the owner chooses Publish.
