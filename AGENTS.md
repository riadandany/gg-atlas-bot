# Kin — Remix guide

The base template defines the base vibe of this project.

A change of brand, industry, assets, language or functionality is not a redesign. Keep the composition, type hierarchy, spacing, material and motion rhythm. Extend those choices to new sections. If the user explicitly asks for a style change, change only those aspects. Preserve later user decisions rather than resetting to demo content.

## What should still feel familiar

Original composition (MotionSites): A dark, futuristic website for a private AI helper, with a glowing purple person made of tiny dots, pixel words saying hello and yellow touches.

Match each new subject to the visual role of the original: preserve scale, silhouette, gaze or travel direction and room for type. Keep the sequence of attention from the opening view to the main action.

## Localized edition: Arabic (`ar`, RTL)

This copy is the **Kin — نظام ذكاء اصطناعي خاص** Arabic edition. `<html lang="ar" dir="rtl">` is set in `client/index.html` and mirrored from `siteConfig.locale.lang` / `siteConfig.locale.dir` at runtime. Page title: `Kin — نظام ذكاء اصطناعي خاص` (keep `client/index.html` metadata and `siteConfig.meta` in sync). The brand mark stays `Kin` / `Kin OS`.

- RTL rules live in `client/src/styles/rtl.css` (imported last in `client/src/index.css`): Arabic font stacks, `letter-spacing: 0` for all Arabic text, generous line-heights, the larger hero-title scale, LTR-isolated digits/kbd, and `.ico-flip` mirroring for `↘`/`↗` glyphs (`[dir="rtl"] .ico-flip { transform: scaleX(-1) }`).
- Base layout CSS uses logical properties (`inset-inline-start/end`, `margin-inline-*`, `padding-inline-*`) so header order, OS widgets, editorial columns and composer mirror automatically. Keep it that way when adding rules; avoid physical `left`/`right` unless the offset is symmetric.
- Fonts: UI/sans `Cairo` (400/500/600) and display `Readex Pro` (500/600), self-hosted through `@fontsource` imports in `client/src/main.tsx`; `Inter` 400/500 remains the Latin fallback. Geist Pixel files stay in `client/public/fonts/` for other locales but are not used by the Arabic stack.
- Digits: Western numerals (`numberLocale: "en-US"`, clock `en-GB`) keep the OS-style telemetry consistent with shortcuts like `⌘S`.
- RTL-specific component logic: `MemorySection.tsx` shows `rememberedPanel.rangeLabels` and swaps ArrowLeft/ArrowRight tab keys for RTL; `AgentsSection.tsx` matches the `الآن` axis label via `timeSavedPanel.nowLabel`; `reveal.ts` formats the time-saved counter with `timeSavedPanel.hmUnits`.

## Where to edit

- Start in `client/src/config/siteConfig.ts` (brand, locale `lang`/`dir`, page title `Kin — نظام ذكاء اصطناعي خاص`, header navigation, hero greeting `مرحبًا، أنا Kin`, OS showcase widgets, Memory datasets, Agents metrics, the 404 copy and interactive demo modal copy) and `client/index.html` (head metadata, OG tags, favicon `/favicon.svg`, and pre-paint `.js` hook).
- Locate live markup and script hooks across `client/src/components/kin/`:
  - `KinHeader.tsx`: `.hd`, `.hd__bar`, `.hd__tile`, `.mark`, `.hd__clock`, `.hd__status`, `.hd__nav`, `.hd__btn` (`#top`, `#status`, `#agents`, `#memory`, `#signin`, `#access`).
  - `KinStage.tsx`: `.stage` (`[data-stage]`), `.hero__title`, `.frame-head` (`[data-frame-head]`), and `.stage__fallback`.
  - `HeroSection.tsx`, `OsSection.tsx` (`#os`), `MemorySection.tsx` (`#memory`), `AgentsSection.tsx` (`#agents`), and `KinDemoModals.tsx` (`#access`, `#signin`, `#status`).
  Change labels, metadata, accessible names and destinations together; keep selector names stable.
- Inspect the typed arrays and dataset objects in `client/src/config/siteConfig.ts` (`header.navLinks`, `os.gallery`, `os.toolbarChips`, `memory.rememberedPanel.datasets` and `rangeLabels`, `agents.timeSavedPanel` and `nowLabel`, `modals.status.subsystems`) before changing item count or order. Preserve stable keys (`Day`/`Week`/`Month` stay English keys) and check the first and last item. `client/src/config/siteConfig.test.ts` guards locale, untranslated English words and dataset shape (`pnpm test`).
- Style and shader anchors:
  - CSS tokens in `client/src/styles/tokens.css`: `--bg`, `--glass-light`, `--l-bg`, `--l-ink-1`, `--l-ink-2`, `--lavender`, `--yellow`, `--cyan`.
  - Layout & responsive rules in `client/src/styles/kin.css` and modal styles in `client/src/styles/modals.css`; color literals `#c4c4ca`, `#46464d`, `#121214`. Retain contrast and the difference between headline, body and utility text.
  - Arabic font faces: `client/src/styles/rtl.css` stacks plus bundled `@fontsource/cairo` and `@fontsource/readex-pro` (arabic + latin subsets) imported in `client/src/main.tsx`; `client/src/styles/fonts.css` still declares the self-hosted `Geist Pixel Square`/`Geist Pixel Circle` faces.
  - Point-cloud shader color stops (`goldenStops`), saturation, bloom, scatter and ground RGB transitions in `client/src/config/themeConfig.ts`.
- Original media (1 PCD, 2 WEBP) live in `client/public/media/` and are referenced from `client/src/config/themeConfig.ts`:
  - `client/public/media/Zaghetto.pcd` (`/media/Zaghetto.pcd`)
  - `client/public/media/gallery-people.webp` (`/media/gallery-people.webp`)
  - `client/public/media/gallery-places.webp` (`/media/gallery-places.webp`)
  Match crop, focal point and transparency. Check alternate sizes and update related references together.
- Keep point-cloud coordinates, color attributes and bounds compatible with `PCDLoader` in `client/src/lib/kin/cloud.ts`. Compare density and framing from each camera stop.

## Motion and input

- Trace engine modules in `client/src/lib/kin/`:
  - `cloud.ts` (`initCloud`, `render`, `resize`, `fit`, `place`, `isWebGLAvailable`)
  - `liquid.ts` (`createLiquid` GPGPU flow/state simulation)
  - `cursor.ts` (`initCursor`, spring gaze & wake stirring)
  - `scroll.ts` (`initScroll`, multi-section pose & dust scatter choreography)
  - `frame.ts` (`initFrame`, pinned OS frame shrink, light-ground transition & floating glass widgets)
  - `reveal.ts` (`initReveal`, word-split reveal, counters & scroll depth)
  - `squircle.ts` (`initSquircles`), `veil.ts` (`addVeil`), `headerClock.ts` (`initHeaderClock`)
- CSS keyframes `hd-pulse`, `blink`, `hd-in`, `title-in`, `block-in` in `client/src/styles/kin.css`; events `pointermove`, `scroll`, `change`, `click`, `hashchange`.
- Check reveal thresholds in `client/src/lib/kin/reveal.ts` against new section heights. A deep link (`#memory`, `#agents`) or a short viewport must not leave content permanently hidden.
- Keep the scene framing and camera motion aligned with the overlay. Recompute canvas bounds after a resize and check the `.stage[data-webgl-fallback="true"]` layout when GPU rendering is unavailable.
- Map the pointer against live stage bounds (`cloud.stageBox`), not a fixed desktop width. Check center, edges and pointer exit. Keep key actions reachable without hover (including mobile menu drawer below `767px`).
- Keep the keyframe origins, delay order and easing. Avoid overwriting an animated transform with a layout transform on the same element.

## Verify the remix

1. Serve over HTTP (`pnpm dev:static` or `pnpm build:static`). Compare before and after at 1440×900, 820×1180 and 390×844. Also test on both sides of the `767px` media query.
2. Test long translations, replacement glyphs and natural line breaks. Update `siteConfig.locale.lang` and `siteConfig.locale.dir` for the locale. Avoid global type shrinkage or clipped controls.
3. Trace the `Day / Week / Month` control in `MemorySection.tsx` and every header/modal link (`#top`, `#os`, `#status`, `#agents`, `#memory`, `#signin`, `#access`) to the intended destination or state. Check touch, keyboard and `prefers-reduced-motion`. Keep content usable if animation stops or WebGL is unavailable. Check console, missing assets and horizontal overflow. Do not connect a demo modal to live transactions or data collection without a request.

Keep this guide at the editable project root (`/AGENTS.md`), outside `client/public/` and `dist/public/`.
