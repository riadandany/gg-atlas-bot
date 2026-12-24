# ATLAS Website

Arabic-first promotional website for ATLAS Bot with Nano Banana 3 layered parallax artwork, the preserved Three.js point-cloud/liquid animation, and a protected `/admin` portal.

## Local development

Use Node 20+ and pnpm 10. Install with `pnpm install` and run `pnpm dev`. The Vite app listens on port 3000 and Express serves `/api/atlas/*`. Run `pnpm check`, `pnpm test`, and `pnpm build:static` before deployment.

## Configure Supabase

1. Open the Supabase project and run `supabase/supabase_schema.sql` in SQL Editor. The script is intended to be re-runnable and does not drop existing data. Review existing table definitions first if tables with these names already exist.
2. Add protected environment values in the hosting dashboard: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_BOOTSTRAP_USERNAME`, and `ADMIN_BOOTSTRAP_PASSWORD`. Never include the service-role key or bootstrap password in source or a `VITE_*` variable. The initial owner is created only on first login when the admin table is empty; the first session must set a new password of at least 12 characters.
3. `/admin` checks each session and permission on the server. Passwords are scrypt hashes; HTTPS cookies use HttpOnly, Secure and SameSite=None for Preview iframe compatibility; all privileged DB operations use the service role only on the server.
4. After first login, replace or remove the bootstrap values in the host's secure environment.

## Subscription database setup

After the existing schema is installed, open **Supabase → SQL Editor** and manually run the complete `supabase/atlas_subscriptions_migration.sql` file in the same project. This additive, re-runnable migration creates the subscription tables and service-role-only redemption RPC; do not run it through the application. It seeds Free at **$0/month**, Pro at **$5/month**, and Pro Max at **$10/month**. An administrator can issue a code by storing only its SHA-256 hash (uppercase alphanumeric normalization) and masked hint, then redeem it for a guild through `atlas_redeem_subscription_code`; plaintext codes must not be stored. API/Vercel application changes require a redeploy. Paid checkout is not active pending a payment provider, so buy buttons are contact-admin placeholders. No database SQL has been executed by the agent.

To store optional plan descriptions, run `supabase/atlas_plan_descriptions_migration.sql` in the same Supabase SQL Editor **after** the subscription migration. It adds a nullable description column (maximum 500 characters) to `atlas_subscription_plans` and is safe to rerun. The public plan API returns this field and the admin plan editor saves it. This SQL remains a manual Supabase step; do not consider it applied until its successful execution is confirmed in the project.

## Discord OAuth

In Supabase Authentication → Providers, enable Discord and enter the Discord application's Client ID and Client Secret directly in Supabase. Add the final production origin to Supabase URL Configuration (Site URL and Redirect URLs), and add the Preview origin if testing there. The site uses Supabase Auth's PKCE OAuth flow and returns to `/`. The supplied bot invitation is used as provided; the separate official community-server invite is not supplied yet and remains an editable setting. A successful bot invitation does not prove website OAuth is enabled.

## Vercel

Import the repository in Vercel at the project root. `vercel.json` runs `pnpm build:static`, serves `dist/public`, routes `/api/atlas/*` to `api/atlas.ts`, and directs other routes to the SPA. Add `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_BOOTSTRAP_USERNAME`, and `ADMIN_BOOTSTRAP_PASSWORD` in Vercel's environment settings. Configure the Supabase redirect allow-list with your actual domain. `.env` is ignored and must never be uploaded. Source is prepared for Vercel; deployment, database SQL execution and OAuth itself require access to the owner's external settings and are not claimed as tested.

## Supplied assets and visual production

The four original images supplied by the owner are preserved under `assets/`. `atlas-logo-original-alpha.png` is the actual RGBA logo; the banner and square preview are opaque RGB images. The site uses the original logo and banner without redrawing or distortion. Parallax environment plates and detached RGBA layers were created with Nano Banana 3 at native 2720×1530 and converted to WebP with alpha preserved.

## Security and admin behavior

Bootstrap credentials exist in protected environment only. On first valid bootstrap login, the server stores an scrypt hash and marks the account `must_change_password`; the owner must set a new 12+ character password. Roles support owner, admin, editor, and analyst; permissions are stored per account and checked on each protected API request. Admin actions are audited without passwords or secrets. The public bot-control panel is explicitly marked “قيد التطوير”.

## Items requiring external setup

The official Discord community-server invite is not provided. The Discord OAuth provider and allowed redirect URLs must be enabled/configured in Supabase. Run the included schema in Supabase SQL Editor before first admin bootstrap. Do not claim OAuth or database writes passed until those external steps are completed and tested.
