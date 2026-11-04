# CostPiolet — DESIGN.md

> **Version:** 1.0 — Draft for Approval
> **Status:** Ready for Review
> **Source of Truth:** PRD.md v1.0 overrides this file on product behaviour. This file overrides any prior chat mockups on visual design.
> **Audience:** Coding Agent, Designer, Reviewer
> **Product:** CostPiolet — Self-Hosted LLM Gateway / Cost-Aware Router
> **Scope:** Web app only. Desktop-first, mobile-usable. No mobile app. No marketing site redesign beyond Landing.

---

## 1. Design Principles

These 5 principles decide every design choice. If a choice conflicts, the higher principle wins.

### 1.1 P1 — Numbers First, Decoration Last
CostPiolet is a control panel for money and reliability. The user must see spend, cache hit-rate, latency, and provider health in under 3 seconds.
- No hero illustration inside the app.
- No decorative gradients, glassmorphism, or animated backgrounds inside the dashboard.
- Every visual element must answer: “How much did I spend? Is it working? What broke?”

### 1.2 P2 — One Action Per Screen
Every page has one primary action. Everything else is secondary.
- Dashboard → Understand status.
- Playground → Send one test request.
- API Keys → Create / revoke one key.
- Providers → Connect / test one provider.
- If a screen has two equal CTAs, the design is wrong.

### 1.3 P3 — Trust Through Clarity
Users hand over LLM API keys. The UI must feel safe, not flashy.
- Show masked keys, never full secrets.
- Show exactly what happened: cached or not, which provider answered, how much it cost.
- Never hide a failure behind a generic “Something went wrong.”

### 1.4 P4 — Consistency Over Creativity
Reuse the same card, table, badge, button, and empty-state pattern everywhere.
- Do not invent a new component for one page.
- If a pattern appears twice, it becomes a reusable component (see Section 5).

### 1.5 P5 — Fast Feels Good
Perceived speed matters as much as real speed.
- Use skeletons, not full-page spinners.
- Stream Playground responses incrementally.
- Optimistic UI only where rollback is safe (e.g. copy button). Never optimistic for revoke / delete.

---

## 2. Visual Direction

### 2.1 Overall Look
- **Style:** Quiet, technical, dense-but-readable developer tool. Think Stripe Dashboard / Vercel Dashboard / Linear, not a landing-page template.
- **Mood:** Calm, precise, trustworthy. Dark sidebar, light content area.
- **Density:** Medium density. Tables show 8–10 rows without scrolling on desktop. Cards have breathing room but no oversized padding.
- **Brand feel:** CostPiolet is infrastructure. The brand should feel like a meter, not a toy.

### 2.2 What This Design Is NOT
- Not a colourful AI chatbot UI.
- Not a purple-gradient “AI SaaS” template.
- Not a marketing site inside the app.
- No emoji as icons. No stock photos. No 3D illustrations.
- No GSAP / scroll animations inside the dashboard. Motion is for feedback only (see Section 9).

### 2.3 Landing vs App
- **Landing page:** May use a stronger headline, one product screenshot, and one pricing / benefit section. Keep it to one viewport of real content + footer.
- **App (Dashboard onwards):** Strict system below. No marketing styling inside the app.

---

## 3. Colors

### 3.1 Rules
- Use color to mean status, not decoration.
- Blue = Primary action / link.
- Green = Success / Saved / UP.
- Amber = Warning / Cached / Degraded.
- Red = Error / DOWN / Destructive.
- Gray = Neutral / Secondary / Disabled.
- Never use color alone to convey meaning. Always pair with text or icon label (see Section 11).

### 3.2 Palette — Light Theme (Default)

| Token | Value | Use |
| :--- | :--- | :--- |
| `bg-page` | #F8FAFC | Page background |
| `bg-card` | #FFFFFF | Cards, tables, modals |
| `bg-sidebar` | #0F172A | Sidebar background |
| `bg-hover` | #F1F5F9 | Row / button hover |
| `bg-success-soft` | #ECFDF5 | Success banner / Cached badge bg |
| `bg-warning-soft` | #FFFBEB | Warning banner / Degraded badge bg |
| `bg-danger-soft` | #FEF2F2 | Error banner / DOWN badge bg |
| `bg-info-soft` | #EFF6FF | Info banner |
| `border` | #E2E8F0 | Card / table / input border |
| `border-strong` | #CBD5E1 | Focus / active border |
| `text-primary` | #0F172A | Headings, KPI numbers, table values |
| `text-secondary` | #475569 | Body, labels, descriptions |
| `text-muted` | #94A3B8 | Placeholders, timestamps, help text |
| `text-on-dark` | #FFFFFF | Sidebar text, primary button text |
| `text-on-dark-muted` | #94A3B8 | Sidebar secondary text |
| `primary` | #2563EB | Primary buttons, links, active nav |
| `primary-hover` | #1D4ED8 | Primary button hover |
| `success` | #059669 | Success text / icon |
| `warning` | #D97706 | Warning text / icon |
| `danger` | #DC2626 | Error text / destructive button |
| `success-border` | #A7F3D0 | Success banner border |
| `warning-border` | #FDE68A | Warning banner border |
| `danger-border` | #FECACA | Error banner border |

### 3.3 Dark Theme
- **MVP Decision:** Light theme only. Dark theme is out-of-scope for MVP.
- Sidebar is dark by design (see above) even in light theme. This is intentional and is not a “dark mode.”
- Do not add a theme toggle in MVP.

### 3.4 Status Colors — Strict Mapping

| Status | Badge Background | Badge Text | Icon |
| :--- | :--- | :--- | :--- |
| UP / Success / Saved | #ECFDF5 | #065F46 | Check circle |
| Cached | #FFFBEB | #92400E | Bolt / Cache icon |
| Degraded / Slow / Warning | #FFFBEB | #92400E | Alert triangle |
| DOWN / Failed / Error | #FEF2F2 | #991B1B | X circle |
| Neutral / Pending / Revoked | #F1F5F9 | #475569 | Minus circle |

> Badge text must always be explicit: “UP”, “DOWN”, “CACHED”, “FAILED”, “REVOKED”. Never a coloured dot alone.

### 3.5 Charts
- Chart palette (max 3 colours per chart): Primary #2563EB, Success #059669, Muted #94A3B8.
- Cost chart: Blue bars / line. Cost saved: Green area / line.
- Cache hit-rate: Single line, green when > 50%, amber when < 50%.
- Do not use rainbow charts. Do not use pie charts for spend in MVP. Use bars / lines only.

---

## 4. Typography

### 4.1 Font
- **Font family:** Inter, system-ui, -apple-system, sans-serif. No custom display font in MVP.
- **Mono font:** JetBrains Mono / ui-monospace for API keys, tokens, costs, latency, JSON, code snippets, request IDs.
- **Rule:** Numbers that matter (spend, tokens, latency, hit-rate) use tabular numbers. Do not use proportional numbers for KPIs.

### 4.2 Type Scale

| Token | Size / Line-Height | Weight | Use |
| :--- | :--- | :--- | :--- |
| `display` | 32px / 36px | 700 | Landing headline only |
| `h1` | 24px / 30px | 700 | Page title (Dashboard, API Keys, etc.) |
| `h2` | 18px / 24px | 600 | Card title, section title |
| `h3` | 16px / 20px | 600 | Sub-section, modal title |
| `body` | 14px / 20px | 400 | Default body, table cells, form labels |
| `body-sm` | 13px / 18px | 400 | Help text, table secondary text |
| `caption` | 12px / 16px | 400 | Timestamps, footnotes, badges |
| `kpi` | 28px / 32px | 700 | KPI numbers only |
| `mono` | 13px / 18px | 400 | Keys, tokens, latency, code |

### 4.3 Typography Rules
- Page title is always H1, one per page, top-left.
- Page description (one line max) is Body, text-secondary, directly under H1.
- Never use more than 2 font weights on one screen (400 + 600/700).
- Never use all-caps for body text. All-caps only for tiny eyebrow labels (11px, letter-spacing 0.05em) on Landing.
- Line length: Body text max 72 characters. Long help text must wrap, not stretch full width.

---

## 5. Spacing and Layout System

### 5.1 Spacing Scale (8px Base)
Use only these values: **4, 8, 12, 16, 24, 32, 48**.
- `4` — Icon to text gap inside a button / badge.
- `8` — Between label and input, between list items.
- `12` — Inside small cards, between form fields.
- `16` — Card padding (default), gap between cards in a grid.
- `24` — Gap between major sections on a page.
- `32` — Page top padding below top bar.
- `48` — Gap before footer / danger zone.

> Do not use arbitrary values like 10px, 18px, 20px. If it is not in the scale, do not use it.

### 5.2 Layout — App Shell
- **Sidebar:** Fixed left, 240px wide on desktop. Dark background (#0F172A). Contains logo, nav, user block at bottom.
- **Top bar:** 56px high, white, border-bottom. Contains page title on mobile only, search (Post-MVP, do not build in MVP), user avatar.
- **Content:** Max width 1200px, centred. Padding: 32px top, 24px left/right on desktop.
- **Grid:** 12-column mental model. KPI row: 4 columns on desktop, 2 on tablet, 1 on mobile. Dashboard main: 2 columns (2/3 + 1/3) on desktop, stacked on mobile.

### 5.3 Card Rules
- Card: White, 1px border (#E2E8F0), 12px radius, 16px padding.
- Card title: H2, 0 margin bottom except 8px gap to content.
- Card footer (if any): Border-top, 12px padding top, right-aligned actions.
- Never nest a card inside a card. Use a divider or section title instead.

### 5.4 Table Rules
- Header row: 12px, uppercase? No — use 12px, 600 weight, text-secondary, no uppercase. Background #F8FAFC.
- Row height: 48px minimum. 1px border-bottom (#F1F5F9).
- Row hover: #F1F5F9.
- Numeric columns: Right-aligned, mono font.
- Status column: Badge, left-aligned.
- Pagination: Bottom-right, “Showing 1–10 of 42”. Page size fixed at 10 in MVP.

---

## 6. Reusable Components

Build these once and reuse everywhere. Do not create one-off variants.

### 6.1 Buttons

| Variant | Style | Use |
| :--- | :--- | :--- |
| **Primary** | Blue #2563EB bg, white text, 8px radius, 32px height | One primary action per screen / modal |
| **Secondary** | White bg, 1px border, dark text | Cancel, secondary actions |
| **Ghost** | No bg, no border, blue text on hover | Table row actions, “View all” |
| **Destructive** | Red #DC2626 bg, white text | Revoke, Delete — only after confirmation |
| **Icon** | 32x32, ghost, icon only | Copy, refresh, more menu |

**Rules:**
- Button label: Sentence case, verb first. “Create API Key”, not “Create” or “CREATE API KEY”.
- Button height: 32px (default), 40px (large, Landing / modals only).
- Disabled: 50% opacity, `not-allowed` cursor, with tooltip explaining why.
- Loading: Show spinner inside button + disable. Label stays visible. Never replace label with spinner alone.

### 6.2 Inputs

| Component | Rules |
| :--- | :--- |
| **Text Input** | White bg, 1px border, 8px radius, 36px height, 14px text. Placeholder is text-muted. Focus: 2px blue ring + border-strong. |
| **Textarea** | Same as text input, min 96px height, resizable vertically only. |
| **Select** | Same as text input. Chevron on right. Options: 14px, no icons inside options. |
| **Toggle** | 36x20 pill. ON = Blue, OFF = Gray. Label on right, not inside toggle. |
| **Checkbox / Radio** | 16x16. Blue when checked. Label on right, 14px. |
| **Search Input** | Text input + search icon on left. No search in MVP top bar — only inside Usage / Logs if needed. |

**Form Rules:**
- Label above input, 14px, 600 weight, text-primary. Required fields show red `*` after label.
- Help text below input, 13px, text-secondary.
- Error text below input, 13px, danger colour, with icon. Input border turns danger on error.
- One field per row for important forms (Keys, Providers). Two fields per row only for Settings (name + email).
- Form actions: Right-aligned. Primary on right, Secondary on left of it. Never centre form actions.

### 6.3 Cards
- **KPI Card:** Label (13px, text-secondary) on top, KPI number (28px, 700) middle, Delta / subtext (12px) bottom. Delta: Green “+12% vs last 7 days” or Gray “— No change”. No chart inside KPI card in MVP.
- **Chart Card:** Title (H2) + time filter (7d / 30d) on top-right, chart below, legend below chart.
- **List Card:** Title + “View all” ghost button on top-right, list below. No pagination inside list card.

### 6.4 Badges
- Height 20px, padding 4px 8px, radius 999px, 12px, 600 weight.
- Use strict status mapping from Section 3.4.
- Examples: `CACHED`, `UP`, `DOWN`, `FAILED`, `REVOKED`, `ACTIVE`.
- Never use badge for decoration. Badge must mean a state.

### 6.5 Modals
- Width: 480px (default), 640px (large, key creation / provider test only).
- Overlay: Black 50% opacity, click outside does NOT close destructive modals. Click outside closes non-destructive modals.
- Header: Title (H3) + X close on right.
- Body: 16px padding, one form or one message.
- Footer: Right-aligned Secondary + Primary. Destructive modal: Primary is Destructive variant.
- **Key Creation Modal (Special):** Shows full key once, with Copy button + warning: “Copy this key now. You won't see it again.” + Checkbox “I have copied the key” enables Done button.

### 6.6 Toasts
- Position: Bottom-right, stacked, max 3 visible.
- Types: Success (green border-left), Error (red), Info (blue). No warning toast in MVP.
- Content: Title (14px, 600) + Message (13px) + Dismiss X.
- Auto-dismiss: 4 seconds for success, persistent for error until dismissed.
- Toast must never cover primary action. On mobile, toast is full-width bottom.

### 6.7 Tabs
- Underline style. Active tab: Blue underline 2px + text-primary. Inactive: text-secondary.
- Tabs are for filtering, not navigation. Do not use tabs for main nav.

### 6.8 Skeletons
- Skeleton: Gray #E2E8F0, 8px radius, shimmer animation (see Section 9).
- KPI skeleton: 28px high block for number + 12px block for label.
- Table skeleton: 5 rows, 48px each, with 3 skeleton blocks per row.
- Chart skeleton: 160px high block.

---

## 7. Navigation and Forms

### 7.1 Sidebar Navigation
- Order (top to bottom): Dashboard, Playground, API Keys, Providers, Usage, Settings.
- Item: 36px high, 8px radius, icon (16px) + label (14px, 500 weight).
- Active: Background #1E293B, text white, left blue bar 3px. Inactive: text #CBD5E1, hover bg #1E293B.
- Bottom block: User avatar + name + email (truncated) + Logout icon. Clicking avatar goes to Settings.
- Collapsed sidebar: Not in MVP. Sidebar is always 240px on desktop, hidden on mobile with hamburger.

### 7.2 Breadcrumbs
- Do not use breadcrumbs in MVP. Sidebar + H1 is enough.

### 7.3 Forms — Page-Level Patterns
- **Create Key Form:** Name (text) → Daily quota (number, default 10000) → Cache toggle (ON) → Cache threshold (select: 0.85 / 0.90 / 0.92 / 0.95) → Create button. Help text under quota: “Resets at midnight UTC.”
- **Add Provider Form:** Provider (select: OpenAI / Gemini / Mistral) → API Key (password input, masked) → Priority (number 1–3) → Test button (secondary) → Save button (primary). Test result shows inline success / error, not a toast.
- **Settings Form:** Name, Email (read-only), Cache threshold default, Change password (link to separate section). Danger zone at bottom with 48px gap: “Delete account” (destructive, requires confirmation modal).

### 7.4 Copy Pattern
- Any key / ID / code snippet has a Copy icon button on its right.
- On click: Icon changes to Check for 2 seconds + toast “Copied to clipboard.”
- Never auto-copy without user click.

---

## 8. Loading, Empty, and Error States

This section is mandatory. Every page must implement all three states. No blank screens.

### 8.1 Loading States
| Context | Pattern |
| :--- | :--- |
| **Page load** | Skeleton cards + skeleton table. No full-page spinner. |
| **Dashboard KPIs** | Skeleton KPI cards (see 6.8). |
| **Table** | Skeleton rows, 5 rows. |
| **Chart** | Skeleton chart block, 160px. |
| **Button action** | Spinner inside button + disabled. Label stays. |
| **Playground send** | Button shows “Thinking…” + streaming text appears. Input stays enabled. |
| **Gateway API** | No UI loading. Streaming must start < 2s or return 504. |

**Rules:** Never show two loading indicators at once. Never show spinner + skeleton together.

### 8.2 Empty States
- Layout: Centred, 48px top padding, icon (32px, text-muted) + title (16px, 600) + description (14px, text-secondary) + one primary button.
- Icon: Use outline icon, not emoji, not illustration.
- Copy must be specific and actionable (from PRD Section 11.2).

| Screen | Title | Description | Button |
| :--- | :--- | :--- | :--- |
| Dashboard | No requests yet | Send your first request through CostPiolet to see spend and cache here. | View API Keys |
| API Keys | No API keys yet | Create one to start using CostPiolet in your app. | Create API Key |
| Providers | No provider connected | Add your OpenAI / Gemini / Mistral key to start routing. | Add Provider Key |
| Usage | No usage yet | Your requests will appear here once you send one. | Open Playground |
| Playground | — | Placeholder in prompt box: “Try: Explain JWT in simple words.” | — |

### 8.3 Error States
- **Inline form error:** Input border danger + error text below field + icon. Example: “API key is invalid. Check and try again.”
- **Page error (500):** Centred card: Title “Something went wrong”, description “Please try again.”, buttons: Retry (primary) + Go to Dashboard (secondary). Never show stack trace.
- **401 Session expired:** Toast + redirect to Login. Message: “Session expired. Please log in again.”
- **404:** Title “Page not found”, description, button “Go to Dashboard”.
- **Gateway API errors:** JSON only (see PRD). In Playground, show error as red banner above prompt box, not as toast. Banner must show `error.code` in mono font + human message.
- **Network offline:** Top banner (amber): “You are offline. Changes will not save.” Do not block UI.

---

## 9. Interactions and Animations

### 9.1 Motion Principles
- Motion is for feedback, not for show.
- Duration: 150ms (micro), 200ms (default), 300ms (modal / drawer max).
- Easing: `ease-out` for entrances, `ease-in` for exits. No bounce, no spring in MVP.
- Respect `prefers-reduced-motion`: Disable all animations if user prefers reduced motion. Skeletons become static gray blocks.

### 9.2 Allowed Animations
| Interaction | Animation |
| :--- | :--- |
| Button hover | Background colour change, 150ms. No scale. |
| Card hover (clickable only) | Border-strong + 1px shadow, 150ms. Non-clickable cards have no hover. |
| Modal open | Fade overlay 150ms + slide-up 200ms, 8px offset. |
| Toast in/out | Slide-up 200ms + fade. |
| Sidebar (mobile) | Slide-in 200ms from left. |
| Streaming text | Characters appear as they arrive. No typewriter effect. |
| Skeleton | Shimmer 1.5s loop, subtle. |
| Copy feedback | Icon morphs to Check, 150ms. |

### 9.3 Forbidden Animations
- No page-transition animations.
- No scroll-triggered animations.
- No GSAP / Lenis / parallax inside the app.
- No animated gradient / background.
- No button scale on click.
- No confetti, no celebration animations.

### 9.4 Interaction Details
- **Hover:** Only interactive elements change on hover. Text does not change on hover.
- **Focus:** Visible 2px blue ring on all focusable elements. Never remove outline without replacement.
- **Click:** Button active state is 90% opacity, 100ms. No ripple.
- **Drag:** Only provider priority uses up/down buttons in MVP. No drag-and-drop in MVP. (Drag is Post-MVP.)
- **Keyboard:** Enter submits forms. Esc closes modals. Tab order follows visual order.

---

## 10. Responsive Behaviour

### 10.1 Breakpoints
| Breakpoint | Width | Behaviour |
| :--- | :--- | :--- |
| **Mobile** | < 768px | Single column, hamburger sidebar, bottom padding for toast |
| **Tablet** | 768–1024px | 2-column KPI grid, sidebar hidden, hamburger |
| **Desktop** | > 1024px | 240px sidebar visible, 4-column KPI grid, max-width 1200px content |

### 10.2 Page-Specific Responsive Rules
- **Dashboard:** KPI grid: 4 → 2 → 1. Chart: Full width on all sizes. Recent requests table → Cards on mobile (each row becomes a card with key, cost, latency, status). Do not horizontal-scroll tables on mobile.
- **Playground:** Prompt box full width. Model + Key selectors stack vertically on mobile. Response area below prompt, not side-by-side.
- **API Keys / Providers / Usage:** Tables become cards on mobile. Each card shows name + status + 2 key metrics + actions (icon buttons). No horizontal scroll.
- **Modals:** On mobile, modal becomes bottom sheet, full-width, max-height 90vh, scrollable body.
- **Forms:** One field per row on mobile. Two-column forms stack to one column.

### 10.3 Touch Targets
- Minimum touch target: 44x44px on mobile. Icon buttons get extra padding on mobile.
- No hover-only actions on mobile. All actions must be visible or in an explicit “...” menu.

---

## 11. Accessibility Requirements

### 11.1 Must-Haves (MVP)
- **Contrast:** Text-primary on white ≥ 7:1. Text-secondary ≥ 4.5:1. Text-muted only for non-essential text (timestamps, placeholders), never for labels or errors.
- **Colour independence:** Status never conveyed by colour alone. Badge always has text. Chart always has legend + value labels. Error always has icon + text.
- **Keyboard:** All interactive elements reachable by Tab. Focus visible (2px blue ring). No keyboard traps in modals. Esc closes modal, returns focus to trigger.
- **Screen readers:** All icons have `aria-label`. All form inputs have associated `<label>`. All tables have `<caption>` or `aria-label` and `<th scope>`. All status badges have `role="status"`.
- **Forms:** Error messages linked via `aria-describedby`. Required fields have `aria-required="true"`.
- **Motion:** Respect `prefers-reduced-motion` (see Section 9.1).

### 11.2 Should-Haves
- Skip-to-content link on every page.
- Landmarks: `<nav>`, `<main>`, `<header>`, `<footer>`.
- Heading order: H1 → H2 → H3, no skipping.

### 11.3 Testing Checklist
- [ ] Tab through entire Dashboard without mouse. All actions reachable.
- [ ] Run axe / Lighthouse Accessibility. Score ≥ 95.
- [ ] Check all status badges in grayscale — still readable.
- [ ] Check with 200% zoom — no clipped text, no horizontal scroll (except tables on desktop).

---

## 12. Page-Level Layout Guidance

### 12.1 Landing
- **Layout:** Top nav (logo left, Login + Get Started right) → Hero (headline + subhead + CTA + one screenshot) → 3 benefits (Cost, Reliable, Control) → How it works (3 steps) → Footer.
- **Hero screenshot:** Real Dashboard screenshot, not a mockup illustration. Border + shadow.
- **No:** Pricing table in MVP. No testimonials in MVP.

### 12.2 Login / Signup
- **Layout:** Centred card, 400px wide. Logo on top, title, Google button (full width), divider “or”, email + password form, link to Signup / Login.
- **No:** Split-screen illustration. No marketing copy on auth pages.

### 12.3 Dashboard (Home)
- **Layout:** H1 “Dashboard” + description → KPI row (4 cards: Spend, Requests, Cache Hit-Rate, Avg Latency) → 2-column: Left (2/3) Cost chart card + Recent requests table, Right (1/3) Provider health card + Cost saved card.
- **Primary action:** None on Dashboard. Dashboard is read-only. “Create API Key” appears only in empty state.
- **Filters:** Time filter (Today / 7d / 30d) top-right of chart card only. No global filters in MVP.

### 12.4 Playground
- **Layout:** H1 “Playground” → Left: Prompt box (textarea, 120px) + Model select + Key select + Send (primary, full width on mobile) → Below: Response card (streaming text + metadata row: provider, model, tokens, cost, latency, cached badge).
- **Metadata row:** Mono font, 13px, separated by dots. Example: `Mistral · 142 tokens · $0.0004 · 842 ms · CACHED`.
- **Error:** Red banner above prompt box (see Section 8.3).

### 12.5 API Keys
- **Layout:** H1 “API Keys” + Primary “Create API Key” top-right → Info banner (blue): “Your keys are shown only once. Copy and store them safely.” → Keys table.
- **Table columns:** Name | Prefix (mono) | Quota (tokens/day) | Cache | Status | Actions (Copy, Regenerate, Revoke).
- **Revoke:** Confirmation modal required. Message: “Revoke key ‘My App’? Apps using this key will stop working immediately.”

### 12.6 Providers
- **Layout:** H1 “Providers” + Primary “Add Provider Key” top-right → Provider cards (one per provider) or table. Each card: Provider name + Health badge + Priority + Test button + Delete.
- **Priority:** Number + Up / Down buttons. No drag in MVP.
- **Test:** Secondary button. Result inline: Green “Connection OK” or Red “Connection failed: <reason>”.

### 12.7 Usage / Logs
- **Layout:** H1 “Usage” → Filters (Key select + Provider select + Cached toggle) → Table.
- **Table columns:** Time | Key (name) | Provider | Model | Tokens | Cost | Latency | Status (Cached / Success / Failed).
- **Row click:** Expands to show request_id (mono) + error_code if failed. No separate detail page in MVP.

### 12.8 Settings
- **Layout:** H1 “Settings” → Sections stacked: Profile → Security → Preferences → Danger Zone.
- **Danger Zone:** Red border card, 48px gap above. Contains “Delete account” destructive button + confirmation modal with typed confirmation (“Type DELETE to confirm”).

---

## 13. Content and Copy Rules

- **Tone:** Plain, direct, technical. No marketing hype inside the app. No “Supercharge”, “Unlock”, “Revolutionize”.
- **Sentence case:** All headings, buttons, labels in sentence case. Exception: Badge text is uppercase (`CACHED`, `UP`).
- **Numbers:** Spend always with `$` + 4 decimals for small amounts (e.g. `$0.0004`), 2 decimals for totals (e.g. `$12.40`). Tokens with comma separator (e.g. `12,400`). Latency in ms, no decimals (e.g. `842 ms`).
- **Empty states:** Always one sentence of what happened + one sentence of what to do next + one button.
- **Errors:** Always: What happened + what to do next. Example: “Daily quota exceeded. Raise quota or wait until midnight UTC.”
- **No lorem ipsum.** No placeholder copy in final build.

---

## 14. What Is Out-of-Scope for Design

Do not design in MVP:
- Dark theme / theme toggle
- Drag-and-drop priority
- Advanced charts (pie, heatmap, Sankey)
- Onboarding tour / coach marks
- Notifications centre / alerts
- Team / roles UI (Member / Viewer)
- Billing / payments UI
- Export to CSV UI
- Mobile app UI

> If a design need is not in this file, reuse the closest existing pattern. Do not invent a new pattern without approval.

---

## 15. Design QA Checklist

Before marking design as done, check:

- [ ] Every page has H1 + description + one primary action (or explicitly none for Dashboard).
- [ ] Every table has empty, loading, and error states.
- [ ] Every destructive action has a confirmation modal.
- [ ] Every key is masked except in one-time modal.
- [ ] All badges use strict status mapping (Section 3.4).
- [ ] All buttons use one of the 5 variants (Section 6.1). No custom buttons.
- [ ] All forms follow label-above-input + help + error pattern.
- [ ] Mobile: No horizontal scroll. Tables become cards. Touch targets ≥ 44px.
- [ ] Accessibility: Contrast, keyboard, screen reader, reduced motion checked.
- [ ] No forbidden animations (Section 9.3). No decorative gradients inside app.

---

## 16. Open Questions for Owner

| ID | Question | Recommended | Status |
| :--- | :--- | :--- | :--- |
| **DD1** | Confirm product name spelling: CostPiolet or CostPilot? Must match PRD D1. | CostPilot | **NEEDS APPROVAL** |
| **DD2** | Confirm light-theme-only for MVP? No dark theme toggle? | Yes — light only | **NEEDS APPROVAL** |
| **DD3** | Confirm sidebar is dark (#0F172A) even though app is light theme? | Yes | **NEEDS APPROVAL** |
| **DD4** | Confirm no drag-and-drop for provider priority in MVP? Up/Down buttons only? | Yes | **NEEDS APPROVAL** |

> Coding agent must not invent new colours, fonts, or components. If a need is not covered here, use the closest pattern and flag it.

---

*End of DESIGN.md — CostPiolet v1.0*
