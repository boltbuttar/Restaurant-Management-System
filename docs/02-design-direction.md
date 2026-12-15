# Design Direction

## Current design: Ombra (chosen Dec 2026)

*Soft light on a plaster wall.* This replaces the palette, type and mood in sections 2 to 4 below, which are kept for history. The motion, performance and accessibility rules still apply.

- **Light is the decoration.** An olive branch throws its shadow at the top of every page (`components/shade.tsx`), swaying slowly. The home page has an afternoon and an evening light (`components/site/wall.tsx`); it follows the restaurant's clock and guests can switch it.
- **Food sits on round plates, words sit on paper.** Plates are the only big round shapes. Cards are white paper with square corners and one long, soft shadow (`shadow-paper`).
- **Colors** (`globals.css`): Bone `#DDD0C0` plaster, Char `#2E2C1F` dark olive for text and main buttons, Ember `#8F3D22` terracotta for links, focus, selected things and charts. Paper `#FFFDF8`, Cream `#FFF8EE` for text on dark.
- **Type:** Marcellus for headings (one weight, never faked bold), Figtree for everything else. Money, times and order numbers are always Figtree: Marcellus draws zero like a capital O.
- **Kitchen screen and pickup board** stay dark and high contrast, for reading from across the room.

---

# Original direction

## 1. References

**What I could and couldn't verify.** I searched Awwwards, Dribbble and Behance. Awwwards listings show awards and studios, but **not** each site's tech stack. So I could not confirm which of these use GSAP. I also have not watched their motion live. The "borrow" column describes what each site is a reference *for*. Please open them and veto any you dislike before I lock the direction.

| # | Reference | Why it's on the list | What we borrow |
|---|---|---|---|
| 1 | **Thunderbuns**, thunder-buns.com (Studio Kogel, Awwwards Honorable Mention, Nov 2026) | Fast-casual food brand, closest in category to an order-forward site | Bold, appetite-first product imagery. A short path from hero to "Order now". Confident type scale |
| 2 | **Delta Cafés**, deltacafes.com (Bürocratik, Site of the Day, Nov 13, 2026) | Award-level food & drink storytelling | Scroll-paced storytelling sections for the About/Home story band. Image-led sections with generous whitespace |
| 3 | **Fosbury & Sons: Restaurant**, fosburyamsterdam.com/restaurant (Twntytwo, Awwwards inspiration element) | Restaurant page in a hospitality brand | Calm, editorial restaurant presentation. Restrained palette. Reservation as a primary CTA |
| 4 | **Restaurant Lyst**, kirksuites.com/restaurant-lyst (Heyday A/S, tagged "scroll" on Awwwards) | Fine-dining scroll experience | Sensory, slow scroll reveals and parallax for the Home hero and gallery |
| 5 | **Shopify Admin (Polaris)** + **fast-food order boards** (two-column "Preparing / Ready") | You asked for Shopify-style admin and KFC/McDonald's-style boards | Admin: index tables, inline bulk edit, save bar, resource detail pages. Board: two big columns, numbers animate across |

Sources: [Awwwards Food & Drink](https://www.awwwards.com/inspiration_search/food-drink/), [Restaurant Lyst](https://www.awwwards.com/inspiration/restaurant-lyst-kirk-suites), [Fosbury & Sons](https://www.awwwards.com/inspiration/restaurant-fosbury-sons-amsterdam), [Dribbble restaurant dashboard search](https://dribbble.com/services/search/restaurant-management-dashboard).

## 2. Moodboard description

*"Warm paper, black ink, one ember."* Off-white, uncoated-paper backgrounds. Near-black, high-contrast editorial type. Food photography shot on dark or natural surfaces, so the image supplies the color and the UI stays quiet. One warm accent marks every action: Order, Reserve, Add to cart. Big serif headlines with tight leading, small sans-serif labels in caps. A grid with lots of air, and full-bleed images that break it on purpose.

## 3. Palette (3 colors + neutrals derived from them)

| Role | Name | Hex | Use |
|---|---|---|---|
| Base | Bone | `#F5F1EA` | Page background (site) |
| Ink | Char | `#1A1714` | Text, dark sections, footer |
| Accent | Ember | `#B8431E` | CTAs, links, focus ring, active states |
| *(tint)* | Ash | `#D9D2C5` | Borders/dividers (Bone darkened, not a new color) |
| *(tint)* | Smoke | `#6B635A` | Secondary text (Char lightened) |

Contrast (WCAG): Char on Bone 15.9:1 · Ember on Bone 4.8:1 (passes AA for body text) · Ember on white 5.4:1 (admin) · Smoke on Bone 5.2:1. All checked with the WCAG formula.

**Admin** uses the same tokens on white (`#FFFFFF`) with Ember for primary actions.
**KDS / board** use Char/black backgrounds and white text. Exception: they add **functional** status colors (amber `#F59E0B` = getting late, red `#EF4444` = late, green `#22C55E` = ready). Status is always also shown by text and icon, never color alone.

## 4. Typography (free, self-hosted via `next/font`, no layout shift)

| Use | Font | Notes |
|---|---|---|
| Display / headlines | **Fraunces** (variable serif, opsz + "SOFT" axes) | Editorial, warm. Used large: 56-120px on desktop |
| UI / body | **Instrument Sans** (variable) | Clean, slightly narrow, reads well at small sizes |
| Numbers on KDS / board | Instrument Sans with `tabular-nums` | Timers and order numbers don't jiggle |

Scale (site): 14 / 16 / 18 / 24 / 32 / 48 / 72 / 112 px, body 18px, line-height 1.6. Admin uses 14px base.

## 5. Three UX surfaces

| | Customer site | Admin | KDS / Pickup board |
|---|---|---|---|
| Feel | Immersive, editorial, animated | Clean, dense, fast | High contrast, glanceable |
| Motion | Rich (GSAP) | Light: 150-200ms CSS transitions, toasts | Minimal: new-ticket slide-in, ready-number pulse |
| Layout | Full-bleed images, asymmetric grid | Sidebar + index tables + detail pages, sticky save bar | Ticket columns (KDS). Two columns, Preparing / Ready (board) |
| Input | Touch + mouse, mobile-first | Mouse + keyboard (shortcuts, ⌘K search) | Touch: ≥ 56px hit targets, no hover-only actions |
| Text | 18px body | 14px | Order numbers ≥ 64px, items ≥ 22px, readable from ~3 m |

## 6. Animation plan (GSAP 3, all plugins incl. ScrollTrigger and SplitText are free)

| Where | Effect | Technique |
|---|---|---|
| Home hero | Headline line-by-line reveal, image slow scale-in | SplitText (lines, masked) + `scale 1.08→1`. **The image is visible from the first paint** (no opacity-0 start), so LCP isn't delayed |
| Story sections | Image parallax, staggered text fade-up | ScrollTrigger `scrub`, `yPercent` only |
| Menu page | Category tabs with sliding underline. Item cards lift on hover with an image zoom inside the mask | GSAP `quickTo` on pointer. CSS hover fallback |
| Category change | Items re-flow | GSAP Flip |
| Add to cart | Item thumbnail "flies" to the cart icon, badge bounces | Flip / motion along a short arc, 400ms |
| Page transitions | Crossfade + slight rise | View Transitions API (React `<ViewTransition>`) where supported, instant elsewhere |
| Pickup board | Number moves from Preparing to Ready, then pulses | GSAP Flip, once |
| KDS | New ticket slides in. Late ticket border turns amber/red | CSS only |

**Performance and accessibility rules**
- GSAP loads only in client components on public pages (dynamic import), never on admin/KDS. Target ≤ 30 KB gz of motion JS on Home.
- Animate only `transform` and `opacity`. Size all media with `width`/`height` or `aspect-ratio` up front, so CLS stays ≈ 0.
- `prefers-reduced-motion: reduce` gets **no** scroll-scrub, parallax, SplitText or fly-to-cart. Content renders in its final state immediately. Implemented once, via `gsap.matchMedia()`.
- No scroll-jacking or smooth-scroll library. Native scroll keeps INP low and doesn't fight assistive tech.
- Text is real HTML and fully present in the server HTML (SplitText runs after hydration), so SEO is unaffected.
- Images: AVIF/WebP, `priority` only on the hero, everything else lazy. Explicit `sizes`.

## 7. Approval checklist
- [ ] References OK (or swap any)
- [ ] Palette Bone / Char / Ember
- [ ] Fonts Fraunces + Instrument Sans
- [ ] Animation plan and performance rules
