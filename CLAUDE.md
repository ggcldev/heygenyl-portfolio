# heygenyl.com — Project Guide for Claude Code

This file is the project's persistent memory. It is committed to git so the same context loads on
any machine. Read it fully before making changes. Keep it updated when conventions change.

Owner: Genyl (freelance SEO specialist + WordPress designer/developer, Philippines).
Live site: https://heygenyl.com · Repo: https://github.com/ggcldev/heygenyl-portfolio (public)

---

## 1. Stack and commands

- Astro 7 (static output, Vite 8) + Tailwind CSS 4 via the Vite plugin. Node 22 (Astro 7 needs
  22.23.4 or newer).
- `compressHTML: true` in `astro.config.mjs` is deliberate: Astro 7's default (`"jsx"`) drops
  the space between text and an inline tag on the next line (the footer statement rendered
  "andclarity over jargon"). Do not remove it without checking every page for joined words.
- Blog is an Astro content collection (`src/content.config.ts`). Services and case studies are
  data-driven from `src/data/site.ts`, rendered by `src/components/ServiceTemplate.astro`.
- `@astrojs/sitemap`, `@astrojs/mdx`, custom `rss.xml` route.

```sh
npm install
npm run dev        # local dev server
npm run check      # astro check (type + template errors)
npm test           # vitest
npm run build      # runs check, then astro build → dist/
npm run preview
```

Always run `npm run build` before pushing content or template changes. It catches broken
frontmatter and missing images.

## 2. Deploy and the cache trap

- **Deploy is fully automatic. Every push to `main` deploys the site and purges Cloudflare.**
  `.github/workflows/deploy.yml` runs: `npm ci` (Node 22) → `npm run build` → FTPS upload of
  `dist/` to Hostinger `public_html/` (`SamKirkland/FTP-Deploy-Action` v4.3.5, pinned to its
  commit hash since 2026-12-05 because the step holds the FTP password) → a final step
  that POSTs `{"purge_everything":true}` to
  `https://api.cloudflare.com/client/v4/zones/$CLOUDFLARE_ZONE_ID/purge_cache` with a Bearer
  token. Never upload by hand and never add a manual "purge after deploy" step; it already exists.
  The workflow also supports `workflow_dispatch` for manual re-runs.
- Secrets live in GitHub Actions, not the repo: `FTP_SERVER`, `FTP_USERNAME`, `FTP_PASSWORD`,
  `CLOUDFLARE_ZONE_ID`, `CLOUDFLARE_API_TOKEN`, plus the variable `PUBLIC_TURNSTILE_SITE_KEY`.
  A fresh clone deploys with zero local setup.
- `scripts/purge-cache.sh` (tracked in git) is the on-demand local Cloudflare purge. It sources
  `.env` from the repo root and requires `CLOUDFLARE_ZONE_ID` and `CLOUDFLARE_API_TOKEN`
  (see `.env.example`). `.env` is gitignored, so on a new machine copy `.env.example` to `.env`
  and fill those two values before running it. Same API call as the workflow's final step.
- The `deploy` branch on origin is an old build-output branch. Ignore it. Never merge it.
- The FTP deploy keeps `.ftp-deploy-sync-state.json` (a list of every file) in `public_html/`.
  `public/.htaccess` refuses all dotfiles over the web except `/.well-known/` (2026-12-05).

**The site sits behind TWO CDN layers:** Cloudflare in front, Hostinger's own CDN underneath
(`x-hcdn-cache-status` header). The deploy purges only Cloudflare. Hostinger's CDN caches static
files like `sitemap-0.xml` for ~31 days and Cloudflare refills from that stale copy.

If a public URL looks stale after a successful deploy:

1. Confirm it is cache, not the build: `curl --compressed "https://heygenyl.com/sitemap-0.xml?cb=$(date +%s)"`
   (cache-buster bypasses both CDNs and shows the true origin).
2. Purge Hostinger first: hPanel → Websites → Manage → Advanced → Cache Manager → Purge all.
3. Then purge Cloudflare: `bash scripts/purge-cache.sh` or re-run the deploy workflow.

Use `curl --compressed`; origin serves brotli, so plain curl looks empty.

## 3. Design system (Kudos-inspired)

The visual design follows the Framer template **https://kudos.framer.media/** for theme, colors,
type, and motion, while keeping the site's own structure and content. The design is already
implemented in `src/styles/global.css` and the components; treat the code as the source of truth.

- Fonts: Space Grotesk (headings), IBM Plex Mono (meta, time, eyebrows), Inter (blog body).
- Light theme (Kudos light bands): ink `#050505`, paper `#EDEDED` (Kudos greyish-white,
  sampled from the template), surface `#FAFAFA`.
- Dark theme ("Kudos palette", dark-first): canvas `#050505`, surface `#0f0f0f`, white text,
  accent-2 orange `#ff4400`.
- **Universal accent green: `#43d39e`** (deeper seafoam; the owner found raw `#00ffc8` harsh).
  Same value in both themes and both bands — always use `var(--color-accent)`, never a
  hard-coded green.
- **No theme toggle.** The site is hard-coded dark (`<html data-theme="dark">` in
  `BaseLayout.astro`). Light appears only as Kudos-style alternating full-bleed section bands:
  add class `band-light` to a homepage section to re-scope tokens to the light palette
  (`.band-light` in `global.css`). Homepage also has a sticky-hero "curtain reveal"
  (`.home-page .hero-shell` in `home.css`) and `+` eyebrow glyphs via `.section-eyebrow`.
- Smooth scrolling: Lenis (`src/scripts/smooth-scroll.ts`, loaded in `BaseLayout.astro`).
  Desktop fine-pointer only; disabled for `prefers-reduced-motion`; touch stays native.
  Glide feel is tuned by `duration` there.
- 20-division viewport grid (`--grid-cell`), card radius 24px, site-shell radius 28px,
  `--page-max: 1920px`.
- Big bold left-aligned hero type (clamp to 4.5rem, weight 800, line-height ~0.95). Uppercase
  eyebrow with a rotated-square accent bullet. Arrow-in-circle button hover.
- Service page sections: PageHero → "What I handle" (Kudos "Our focus": sticky left header +
  numbered list with staggered scroll reveal) → Explore children (hubs only) → Best fit (two mint
  checklist columns) → Process (ghosted step numbers) → FAQ accordion → CTA.

A scraped snapshot of the template used to live in `.reference/kudos/` (gitignored, local-only,
not on GitHub). It is optional; the live template URL is enough for reference.

## 3.5 Kudos redesign status (as of 2026-10-18, session work — read before continuing)

Homepage was rebuilt section-by-section to mirror https://kudos.framer.media/. It went LIVE
2026-10-18 (pushed at `7c4177c` on the owner's go). Push = live deploy, so every push still
needs the owner's explicit go. Done:

- Hard-coded dark-first, theme toggle deleted; light appears via `.band-light` full-bleed bands.
- Sticky hero curtain reveal; Lenis smooth scroll (desktop only); dashed column guides + grain
  backdrop on body; universal h2 scale (64px, blog exempt); universal accent `#43d39e`.
- Sections done Kudos-style: Featured Projects (pinned bottom-ish horizontal scroll, 5 cards,
  live client-site screenshots, mono numbering; owner KEEPS this own design — a full Kudos
  "Created with clear purpose" rebuild was tried 2026-10-17 and rejected). Cards are dark
  Kudos "studio" cards with the screenshot on a CSS laptop (`.featured-project-device`,
  76% wide, 86% on phones). On desktop the heading pins at 9vh and card width follows
  screen height (`(91vh - 352px) * 1.6`, 600-960px) so the FULL description always fits
  under the pinned card (owner approved on MacBook Air + 27"; don't clamp the text),
  My Approach (black progress bars 25-100% +
  animated tick stripes + scroll-grow), Services (black + seafoam value cards, RANK/BUILD
  watermarks, sub-service chips), What Clients Say (light band, Lifted logo + reset-to-first
  on scroll), Recent Posts ("Insights" 3-col header + 4 top-aligned cards, auto-newest-4;
  cards sit exactly between the dashed guides via `--shell-pad`, image shape per slot
  2:3 / 1.68 / 3:4 / 3:2, phones 4:3), FAQ (grouped categories, continuous numbering,
  dotted-plus, no CTA button — the closing CTA covers it).
- Agency logo strip right after the hero (`AgencyLogos.astro`, logos in
  `src/assets/agencies/`): top of the light band (`band-light`, same #ededed paper as
  Featured Projects, dashed rule under it); Kudos ticker, label in the first guide column, 8 agency logos in their own
  colors, pause on hover, static for reduced motion. Logo prep: 51Blocks' light-grey
  "BLOCKS" darkened to #4a4a4a for the light band, Rock Star JPG keyed to transparent,
  Rock Star + InnoVision taglines cropped, Dig Designs white PNG recolored to their site
  colors (their SVG needs an unembedded font). Lifted + Tech Pro are svgo-optimized SVGs;
  the rest are PNGs (Astro ships small WebP). Dealers United is only a 171px PNG.
- Brand logo (owner's own, 2026-10-18): source files `src/assets/brand/heygenyl-logo.svg`
  (dark) + `-white.svg`, stacked HG mark over "heygenyl". Header uses `Logo.astro`, a
  side-by-side version built from the same paths (wordmark scaled 2x, centered on the mark;
  ink = currentColor, G = `--color-accent`), height `clamp(1.75rem, 2.25vw, 2.4rem)`.
  Initials-only "HG" files (`heygenyl-mark-*initials-only.svg`) → `LogoMark.astro`, shown
  in the footer above the statement (links home, ~52px at 1440).
  Favicon `public/favicon.svg` = HG mark on a #050505 rounded tile; linked as
  `/favicon.svg?v=2` because Hostinger's CDN caches static files ~31 days.
- Scrolled header (`.site-header.is-scrolled`) stays dark: 94% paper, 6% hairline, black
  shadow. Never tint shadows/borders with `--color-ink` there (ink is white on this site, the
  owner called the old white glow "lighted"); padding stays fixed so nothing shifts.
- Homepage only (`src/scripts/hero-header.ts`, 2026-10-18): while the hero is behind the
  header, `.is-over-hero` removes the bar, blur and line so the hero waves run seamlessly
  behind the menu (Kudos does the same); the wave canvas reaches up by `--site-header-h`.
  The dark bar returns once the next section slides under the header. Kudos also hides its
  nav on scroll-down; we don't (not asked).
- Header height is one token, `--site-header-h` (global.css :root): clamp(4rem, 0.95 grid
  cell, 5.75rem) on desktop (64px at 1280, 68 at 1440, 91 at 1920), 2.9 grid cells on phones
  (owner: logo/menu were too tight to the top). Used by the header, blog reading bar, hero
  min-height, wave canvas, and Featured's pin (`--featured-stick-top` ≥ header + 1rem).
- Full-site QA 2026-10-18 (owner asked: security, bugs, dead code, all devices). Fixed: blog
  post grid on phones (`.post-layout` needs `minmax(0, 1fr)`, an `auto` column grew past the
  screen), case-study card areas squeezed on iPad (`md:col-span-2`, not `lg:`), `window.gtag`
  now global (audit GA event never fired), CSP connect-src allows `*.google-analytics.com` +
  `*.analytics.google.com` (GA regional endpoints), /contact/thanks/ noindex + out of the
  sitemap + dev-speak copy removed, a blog metaTitle that held a description, contrast
  bumps (footer statement 50%, two-tone headings 47%, testimonial tabs, blog tag pills),
  tabpanel on a div, "Menu" button label, 2x author photo, robots.txt `Disallow: /api/`,
  starter-theme leftovers deleted (public/SS-*.png demo screenshots were live, AI faces,
  ~2.5 KB dead CSS for the removed /tools page). Astro 6.0.3 → 6.4.8 (+ mdx 5.0.6, sitemap
  3.7.4, check 0.9.10) + `npm audit fix`: 18 advisories → 6, the rest need Astro 7 / sharp
  0.35 (majors) and don't apply to a static build. Device sweep tool: 13 viewports
  (Galaxy Fold 280 → 1920). Known/intentional: 10.4px mono eyebrows, decorative RANK/BUILD
  watermarks and step numbers below contrast minimums.
- CtaArrow = 3 dots morphing to arrow on hover (no circle fill) + green underline sweep.
- Perf pass done: external CSS (inlineStylesheets "never"), ~715 lines dead CSS purged,
  blog images downscaled to 1600px cap, 3 font preloads.
- Footer redesigned Kudos-style (`Footer.astro` + `.site-footer__*` in global.css): cropped
  HEYGENYL watermark, two-tone statement, mono meta, huge obfuscated email, big nav with
  dotted leader line, Services/Legal mono columns.
- Closing CTA redesigned: left-aligned two-tone heading + eyebrow + accent green button.
  Colors follow Kudos' newsletter (2026-10-18): light band one step darker than the FAQ
  above, and the footer starts flush under it on the homepage (no 4rem dark gap, no top
  border).
- Darker light band `.band-light.band-shade` (global.css, paper #e8e8e8 vs #ededed; Kudos
  #f5f5f5 vs #fafafa) on Services, What Clients Say and Next Step (owner's pick). Featured,
  My Approach and FAQ stay #ededed.
- Kudos primary buttons (`.button.primary` in global.css): light gray `#e0e0e0` fill, corner
  crop-mark ticks (::before), dotted-colon ornament (::after, auto-hidden via `:has(.cta-dots)`
  when CtaArrow morph markup is embedded), `.accent` variant = seafoam fill. Homepage buttons
  embed `<CtaArrow className="button-cta">` for the dots-to-arrow morph; cookie banner excluded.
- Recent Posts section is now dark (band-light removed).

NOT yet done: inner pages (services, case studies, contact, blog) still old design.
Hero H1 is "Freelance SEO Specialist & Web Designer for Local Businesses and Agencies" (first
half in accent green via Hero's `titleAccent` prop, "&" kept with "Web" by a no-break space,
size lg 4.75rem / md 4.4rem / sm 7.3vw / 10vw, a touch smaller than before) and the
role line "SEO Specialist | Website Designer" (owner, 2026-10-18); the hero intro
and homepage meta title still say "WordPress SEO expert" (SEO wording, owner's call).
New case studies added: Tink Recruitment
(technical SEO) + LegitFit (SaaS) — proof points are metric-free placeholders awaiting real
numbers. Testimonials 2 & 3 are "Your Name Here" placeholders.

### 3.5b Hero wave background (added 2026-10-18)

Kudos' hero runs a heavy Framer WebGL shader: a turbulence field mapped onto 5 very dark greys
(#050505..#1a1a1a, out of order so it reads as rolling waves), zoomed far in (scale 0.4),
time x0.3, full resolution, 60 fps. Owner wanted a light version. Rejected rounds: high-contrast
grey ribbons ("heavy"), still prism fan of spectrum light ("not moving"), spectrum-coloured
ribbons ("too heavy, Kudos is more of a waves"); dark spectrum tints test muddy; a lighter
2-layer variant ("awful, burning"); 4 simple options A-D (all rejected). CURRENT (owner:
"exact Kudos copy but don't copy the whole thing"): the Kudos look rebuilt from scratch in our
own GLSL with their published-look settings in `LOOK` (zoom 0.4, bend 0.4, wave 2, speed 0.3,
five tones #050505..#1a1a1a blended by OKLab lightness, exposure/contrast 1.1); one turbulence
pass read as three phase-shifted waves (1:2:1); our own seeds/angle. No Framer code copied.
Owner then added (approved "great job"): a thin brand-colour rim (`EDGE` in hero-shader.ts:
green #43d39e → teal → blue → violet, biased to green/teal) only where a wave rises into its
crest, fading in toward the screen edges and kept out from behind the headline. Final build:
script 6.8 KB (3.4 KB gzip), Lighthouse 99 mobile / 100 desktop, TBT 0.
`src/scripts/hero-shader.ts` + `<canvas class="hero-shader">` in `Hero.astro`, ~5 KB, no
library. LESSON: match the reference by reading its shader settings and sampling pixels first.
Drawn at 0.34x resolution and stretched, 30 fps cap, paused when the next section
covers the sticky hero or the tab is hidden, starts after load + idle, one still frame for
reduced motion / data saver, cursor push on fine pointers, stops itself if early frames are
slow. Grain comes from the existing body::after overlay. SKIPS ENTIRELY without a real GPU
(probe canvas + renderer name): forced SwiftShader made Lighthouse block ~10 s as soon as any
WebGL context existed. Normal Lighthouse (no WebGL, like PageSpeed) = 99, TBT 0. Headless
test browsers have no GPU, so use `/?shader=force` on the dev server to see it (dev-only).

### 3.6 Free SEO audit (hero lead magnet, added 2026-10-18)

Owner's spec: visitor enters a website, gets a `.xlsx` of their pages and issues (titles,
descriptions, H1s, structured data...). No separate page, no keyword target (lead magnet,
not a ranking page). Two steps in the hero row (owner's call): website + "Get my free audit"
(the audit starts at once), then email + "Get my report" (download when both are done).
No eyebrow, intro text or note under the form (owner removed them).

- **Worker** `workers/seo-audit/` (Cloudflare Worker, route `heygenyl.com/api/seo-audit/*`,
  owner picked it over PHP on Hostinger). `/start` {url, token}: Turnstile check, homepage +
  robots.txt + sitemaps (index children, .gz), picks up to 50 pages homepage-first, falls
  back to homepage links; returns a signed 20-min session (HMAC keyed off the secret, with a
  random nonce) plus one HMAC key per page URL. `/pages` {session, urls<=3, keys}: refuses
  any URL without its key (403), so a session can't be used to fetch arbitrary paths; checks
  pages 2 at a time. FREE-PLAN LIMITS shape it: 50 fetches/request (budget comment in
  index.ts) and ~10 ms CPU/request: HTML parsing is ~1-4 ms/page (so 3 per batch), and
  sitemaps are parsed only for the first 400 entries per file (`parseSitemap(xml, max)`;
  the rest are counted with indexOf; parsing 50k URLs fully cost ~140 ms). `wrangler dev`
  does NOT enforce CPU limits, so benchmark parsing in Node when changing it.
  HOSTINGER (incl. heygenyl.com itself): its hCDN sees every Worker request as one client
  (Cloudflare egress) and answers 429 after ~15 quick requests (or 4 at once), then blocks
  for ~5 min (measured 2026-10-18 from an edge `wrangler dev --remote` session; 1 request per
  1.5 s held). So: responses with `x-hcdn-request-id` / `platform: hostinger` mark a strict
  host → /start reads robots + sitemaps one at a time and returns `paceMs` 1500 (robots.txt
  Crawl-delay is honoured too, max 5 s) → the browser runs one batch at a time and the
  Worker spaces pages. Any 429/503 → browser slows down (2.5 s gaps, 8 s pause), stops after
  2 fully refused batches, and unchecked pages are reported as "Page not checked (site limits
  fast checks)" (Low) instead of failing. Homepage/robots 429 → clear "try again in about 5
  minutes" error. Testing against heygenyl.com from the edge can lock it out for ~5 min.
  ANTI-SPAM (owner, 2026-10-18): 3 audits per visitor per 24 h (IPv4 address or IPv6 /64,
  `visitorKey`), stored in Workers KV `AUDIT_LIMITS` (id in wrangler.toml), checked after
  Turnstile and counted only when /start succeeds; 4th → "You've used your 3 free audits for
  today…" (`daily_limit`). Plus the 3/min `START_LIMITER`. The owner's own IP is limited too.
  Turnstile is now VISIBLE (`appearance: "always"`), shown only after "Get my free audit" is
  clicked; the scan starts once it passes; tokens must carry action `seo-audit`. Local
  `audit:dev` keeps its own KV copy in `workers/seo-audit/.wrangler/state` (delete the `kv`
  folder to reset local counts).
  Only public domain names are fetched (no IPs, internal names, odd ports). CORS:
  production allows no cross-origin callers; `ALLOWED_ORIGINS` for localhost lives only in
  `.dev.vars` (restart `audit:dev` after editing it).
- **Browser** `src/scripts/seo-audit.ts` + `SeoAuditForm.astro` (slot in `Hero.astro`):
  batches of 3, two in flight, one slower retry of 429/503 pages, builds issues + Excel locally (report code is
  a lazy chunk), downloads it, then emails the lead via FormSubmit AJAX to hi@ (dev logs it
  to the console instead). The email never goes to the Worker.
- **Seeing who uses it** (added 2026-12-05; before this only a finished audit with an email
  left any trace). GA funnel events from the browser, cookie-accepters only, no website or
  email in them: `seo_audit_start` (website submitted) → `seo_audit_pages_found` (security
  check passed, site read) → `seo_audit_ready` → `seo_audit_email` → `seo_audit_complete`,
  plus `seo_audit_error` {reason = Worker error code} and `seo_audit_captcha_error` {code}.
  The full count is in the Worker's logs (Cloudflare → Workers → heygenyl-seo-audit → Logs):
  `audit_started` {host, pages} and `audit_refused` {code}. A Turnstile secret that
  Cloudflare rejects now returns `not_configured` (503) and logs an error instead of
  looking like a failed check. Worker changes need `npm run audit:deploy`.
- **Shared, unit-tested** `src/lib/seo-audit/` (url, sitemap, extract, rules, xlsx, report),
  `tests/seo-audit.test.ts`. The `.xlsx` writer is home-made (stored zip, inline strings,
  styles, frozen header + filters); Excel opens it without repair (checked 2026-10-18).
- **Local:** `npm run audit:dev` (port 8787, `workers/seo-audit/.dev.vars` from the
  `.example`, Cloudflare test keys) + `npm run dev`. Don't test against heygenyl.com
  repeatedly: Hostinger's CDN 429s your IP for a while (happened 2026-10-18).
- **Deploy (separate from the site push):** owner runs `npx wrangler login` once, sets
  `npx wrangler secret put TURNSTILE_SECRET --config workers/seo-audit/wrangler.toml`, then
  `npm run audit:deploy`. Site needs `PUBLIC_TURNSTILE_SITE_KEY` (GitHub var exists) and
  that Turnstile widget must allow heygenyl.com. First live lead may trigger a FormSubmit
  "activate" email for the new form.

## 4. Services information architecture

Nested under two category hubs. Each page is a thin wrapper that calls
`getServiceBySlug("<nested-slug>")` from `src/data/site.ts`.

| URL | Slug | Note |
|---|---|---|
| `/services/seo/` | `seo` | Hub. The only indexable service page. |
| `/services/seo/local-seo/` | `seo/local-seo` | noindex |
| `/services/seo/technical-seo/` | `seo/technical-seo` | noindex |
| `/services/seo/wordpress-seo/` | `seo/wordpress-seo` | noindex |
| `/services/web-design/` | `web-design` | Hub, starter copy, noindex |
| `/services/web-design/wordpress-web-design/` | `web-design/wordpress-web-design` | noindex |

- 301 redirects for old URLs live in both `public/.htaccess` and `astro.config.mjs` `redirects`.
  Keep them in sync.
- `noIndex: true` on a service renders meta robots noindex and drops it from the sitemap.
- Nav and footer list all six via `navLabel`. Homepage and `/services/` list only the two hubs.
- Helpers in `site.ts`: `activeServiceOrder`, `activeServicePages`, `topLevelServicePages`,
  `getChildServices(slug)`.

## 5. Content briefs

`src/data/content-briefs.md` holds positioning, tone, and internal-linking notes for every
service and case-study page. **Read the matching brief before writing or editing service or
case-study copy.** It is internal: never import it into a component and never paste its
instructional text into rendered fields.

Case-study metrics are anonymized until the owner supplies real numbers. Do not invent figures.

## 6. Blog: how posts are created (follow exactly)

### File layout

One folder per post under `src/content/blog/`, named with the URL slug. The markdown file and
all images sit inside that folder. Images are `.webp`, referenced with relative paths.

```
src/content/blog/why-duplicate-content-is-an-seo-issue/
  why-duplicate-content-is-an-seo-issue.md
  why_duplicate_content_is_an_seo_issue_featured_image.webp
  1_how_duplicate_content_damages_your_seo.webp
  2_how_to_fix_it.webp
```

Body images are numbered by section (`1_…`, `2_…`) and named after the H2 they illustrate.
Reference them with angle brackets so spaces survive: `![alt](<./1_section_name.webp>)`.

### Frontmatter (schema in `src/content.config.ts`)

```yaml
---
title: "Why Duplicate Content Is an SEO Issue"          # H1, Title Case
metaTitle: "Why Having Duplicate Content Is an Issue for Your SEO"   # optional SERP title override
slug: "why-duplicate-content-is-an-seo-issue"           # URL, lowercase-hyphenated
description: "…"        # 140–160 chars, meta description, ends with a soft CTA where natural
excerpt: "…"            # one sentence shown on the blog index
image: "./…_featured_image.webp"
imageAlt: "Descriptive alt text of the featured image"
pubDate: 2026-03-04     # YYYY-MM-DD
updatedDate: 2026-03-04 # optional, only when materially revised
tags:                   # exactly 3, pick from the existing set
  - SEO
  - Technical SEO
  - On-Page SEO
---
```

Existing tags (reuse these, add new ones sparingly): SEO, Technical SEO, SEO Audit, SEO Strategy,
Local SEO, Content Strategy, AI Search, On-Page SEO, Keyword Research, Landing Pages, Site
Architecture, Site Migration, Website Redesign, Business Growth.

For step-by-step "How to" posts add `howToSteps` (name, text, anchor) and optionally
`howToTotalTime` (ISO 8601 duration such as `PT2H30M`). The site turns these into HowTo
structured data. Anchors must match the generated heading ids, e.g. `step-1-crawl-your-site-first`.
See `how-to-conduct-a-technical-seo-site-audit.md` for the canonical example.

### Post structure (in order)

1. **Opening**: 2–3 short paragraphs that answer the title question directly. No throat-clearing,
   no "In today's digital landscape".
2. **`**Key Takeaways**`** bold label followed by 4–6 bullets. One line each.
3. **Body H2 sections** (typically 6–12). H2s are statements or questions, Title Case. Each
   section gets a real explanation, not a listicle stub. Use bullets for genuine lists,
   markdown tables for comparisons, and one illustrative image per major section where useful.
4. **Closing section** that reframes the takeaway, ending with the CTA paragraph (see below).
5. **`## Frequently Asked Questions`** with 4–6 `###` questions and 1–3 sentence answers.
   The FAQ is always the last section.

Length: 1,300–3,500 words for standard posts, up to ~5,000 for checklists and audits.

### Voice and style

- First person singular ("I", "my service"), speaking directly to a business owner ("you").
- Plain, confident, practical. Short sentences. Short paragraphs, often one to three sentences.
- Explain the mechanism, then the consequence. "Google picks one and ignores the other. You lose
  visibility. There is no notice."
- Spell out contractions in most cases ("does not", "that is", "it is"). Sparing use of
  "let's" in CTAs is fine.
- No hype, no filler, no emoji, no em-dash-heavy prose. No "In conclusion".
- Show real tool names and concrete examples (Screaming Frog, Search Console, Semrush).

### Links

- External links use raw HTML so they open in a new tab:
  `<a href="https://…" target="_blank" rel="noopener">Google Search Console</a>`.
  Link to authoritative sources and tools, 2–7 per post.
- Internal links to service pages use the same HTML form and point at the live nested URLs:
  `/services/seo/` (primary) or `/services/seo/local-seo/` when the topic is local.
- Every post ends with a "free SEO audit" CTA before the FAQ. Two accepted shapes:
  - Plain: "Get your free SEO audit and find out which pages on your site are working against
    each other right now."
  - Linked: "If you want a second set of eyes on your site, book a free audit through my
    <a href="/services/seo/" …>SEO specialist service</a> and I will help you find the issues
    that are actually worth fixing first."

### Publishing checklist

1. Folder + `.md` + `.webp` images in place, featured image present.
2. Frontmatter validates: exactly 3 tags, dates in `YYYY-MM-DD`, alt text on every image.
3. Key Takeaways present, FAQ last, CTA before FAQ, at least one internal service link.
4. `npm run build` passes.
5. Commit on `main` with a message like `Add <post title> blog post`. Push. Deploy runs itself.
6. If the sitemap or post looks stale after deploy, follow §2.

## 7. Working conventions for Claude

- Do not rewrite existing posts' voice or structure when editing; match what is there.
- Do not invent client metrics, testimonials, or results.
- Do not add new dependencies without asking.
- Keep `.htaccess` and `astro.config.mjs` redirects in sync when URLs change.
- Ask before changing the services IA, the design system tokens, or anything in `deploy.yml`.
- When conventions change, update this file in the same commit.
