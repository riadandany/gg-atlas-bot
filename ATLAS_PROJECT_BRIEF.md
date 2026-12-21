# ATLAS Website — Project Brief

Official Arabic-first RTL website for ATLAS Bot, a Discord community bot. The owner selected a complete rebrand from the previous Kin template while preserving its Three.js point-cloud, liquid wake, scroll choreography, and interactive 3D motion. Use the supplied brand artwork as the source of truth; retain deep navy, cobalt, sky-cyan and white. Use Nano Banana 3-generated layered scenery as scroll-driven parallax and do not invent unsupported live bot claims.

## Owner-provided public details
- Display name: ATLAS Bot.
- Bot invitation URL: https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot
- Supabase project URL is held in the project's secure configuration, not in source.
- The official community-server invite was not provided; keep it configurable and do not fabricate one.
- Public control panel must remain clearly marked “قيد التطوير”.

## Product expectations
- Arabic-first, correct RTL, responsive landing page, premium restrained glass treatment and accessible reduced-motion behavior.
- Public Discord OAuth via Supabase when the provider is enabled; display a truthful setup error if it is not.
- Private /admin with server-verified authentication, multi-admin roles and granular permissions, hashed password storage, rate limits, secure cookies, audit log, editable settings/features.
- Supabase RLS blocks anonymous writes; service_role is server-only.
- Required deliverables include schema, env example, setup instructions, the four original supplied assets, and this brief.

## Security / launch boundary
Initial admin credentials are stored only in protected project secrets and are one-time bootstrap values. The first login requires a new strong password. OAuth, Supabase migrations, community invite, and external production domains must be verified/configured before claiming production readiness.
