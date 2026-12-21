# ATLAS Website — Architecture & Design

## Overview
A private Arabic-first Discord bot site that replaces the Kin brand while preserving the existing Vite, React, TypeScript, Express and Three.js foundations. The original point-cloud + GPGPU/liquid interaction remains as a living visual signature. The product uses Nano Banana 3-generated full-resolution 16:9 environment plates and RGBA mid/near cutouts, with a fixed parallax stage over four scroll chapters. User-facing copy stays real HTML for accessibility and RTL.

## Design direction
- **Movement**: premium orbital-futurist editorial — deep oceanic blue worlds, glass architecture, restrained cyan signals and cinematic negative space.
- **Principles**: generous copy pockets; coherent depth/camera language; minimal glass chrome; no unverified feature promises. Soft motion yields to readability, touch and `prefers-reduced-motion`.
- **Palette**: navy `#061326`, cobalt `#0c376c`, sky-cyan `#58d5ef`, ice white `#eaf9ff`. Cyan is the signal color, not a blanket glow. Supplied brand art is authoritative.
- **Layout**: full-bleed four-chapter scene stage with independently transformed background/mid/near planes, Arabic copy on clean negative space, corner glass navigation, and a feature bridge.
- **Signature**: original ATLAS artwork; point-cloud bust remixed in cyan-blue; detached glass orbital geometry; scroll dolly/crossfade depth.
- **Typography**: Cairo for Arabic UI/body and Readex Pro for display; no tracking on Arabic runs; preserve the original self-hosted font strategy.
- **Voice**: concise, confident, community-first. Example: “عالمٌ أكثر تنظيمًا.” / “أضف ATLAS إلى سيرفرك”.

## Rendering and interaction
- The layered stage has four authored scenes, each with a 2720x1530 opaque plate and isolated transparent generated cutouts where available. 88%-quality WebP keeps alpha and native pixel dimensions. Each scene crossfades and dollies from normalized scroll progress; pointer parallax is disabled for coarse pointers and reduced motion.
- Existing PCD WebGL point-cloud, cursor gaze and liquid wake remain above the images and below HTML copy. Mobile uses safe-cropped static layers and editorial copy flow.
- Header links scroll to chapters; Discord invitation uses the supplied URL. Discord OAuth begins with Supabase Auth when configured. Public dashboard CTA is marked in development.

## Backend/security
- The existing Express server handles ATLAS API routes. Supabase service role is server-only; public config reveals only the URL + anon/publishable key. RLS separates public read from admin actions.
- Admin passwords are scrypt-hashed, session tokens HMAC signed, HttpOnly cookies use HTTPS/SameSite=None for Preview and secure production. Login is rate-limited; every admin route refetches active status and permission grants. Audit excludes secrets/passwords.
- `api/atlas.ts` exposes the same API as a Vercel serverless function; `/api/atlas/*` rewrites to it and all other paths serve the Vite SPA. No Vercel secret is present in source.

## Project layout
- `client/src/pages/Home.tsx`: marketing scroll scenes, CTA, Supabase Discord OAuth, retained WebGL.
- `client/src/pages/AtlasAdmin.tsx`: private admin UI.
- `client/src/styles/atlas.css`, `admin.css`: responsive design.
- `server/_core/atlasApi.ts`: public config, admin auth, settings/content/role APIs, audit.
- `api/atlas.ts`, `vercel.json`: Vercel API adapter.
- `supabase/supabase_schema.sql`: persistent schema/RLS.
- `assets/`: supplied original brand files; `client/public/media/atlas/`: logo, banner and WebP layers.
