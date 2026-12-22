# Design system

The IAS Fake design system, which styles the control page at `/__fake/ui`. Its tokens are the Tailwind theme in `src/app/scenarios/assets/control-page.css`; the page uses Regular and Bold BC Sans and the BC logo from `src/app/scenarios/assets/ui/`. The page is plain markup and scripts, so each component is a Tailwind class there (`btn`, `callout`, `client`, `row`, `log`).

## Principles and rules

A clean, focused system for the IAS fake's control page and the admin tools around it. These are developer tools for running a local fake of a BC Government API. They follow the B.C. Design System, adapted for dense developer screens in light and dark.

### Principles

- **Say what it does, plainly.** The people using these tools are developers in the middle of a test run. Every screen answers three questions: what is the fake doing now, for which client, and how do I change it?
- **Never pass for production.** Every screen opens with the NOT PRODUCTION notice as an `info` Callout with a `danger` rule in place of the blue one. Nothing here imitates a real BC Government sign-in or service page.
- **Quiet chrome, loud state.** The header, nav and cards stay neutral. Colour goes to what changed: a faulted route, a skewed clock, a failed call.
- **Words carry meaning, colour backs them up.** Every status has a word ("Fault", "Slow"). No dot, rule or tint stands alone.

### Content

- Write in sentence case, in plain present tense, addressing the developer as "you" only when needed. No exclamation marks and no emoji.
- Name things by what the fake does, not how it's built: "Responses", "Active scenarios", "Recent calls".
- State consequences in full. From the control page: "Clears every scenario on this target, not one route's. A global scenario still fires for a client afterwards."
- The not-production notice reads: "NOT PRODUCTION. No sign-in: anyone who can reach this address can change what the fake answers." Keep the capitals on NOT PRODUCTION only.
- Show machine values (routes, client ids, status codes, JSON) in `code` or `log` mono, exactly as sent.
- Error text says what to enter: "Enter a number from 0 to 60000."

### Colour

- Light is the first theme; dark is the same set of names. Set `data-theme="dark"` on `<html>` to switch, and follow `prefers-color-scheme` by default.
- Ground: `surface` for pages and cards, `surface-subtle` for the nav bar, logs and code, `surface-info` for selection and info callouts.
- Text: `text` on every ground; `text-secondary` for hints and descriptions on `surface` and `surface-subtle` only.
- Brand: `primary` (BC blue `#013366`) fills the primary button and marks selection; text on it is `on-primary`. Use `primary-text` for blue words on `surface`. In dark, `primary` lightens to `#8bbcf0`, so `on-primary` turns dark.
- `accent` (BC gold `#fcba19`) appears only as the 4px rule under the header and over the footer. Never use it for text or fills.
- Status: `danger`, `success` and `warn-border` mark rules and dots; their `-bg` tokens fill callouts, with `text` on top. Light `warn-border` is `#f8bb47` and reaches only 1.7:1 on `surface`, so a warning always shows a word.
- Links are `link`, underlined, with the underline removed on hover.
- Every text pair in the dark theme holds at least 4.5:1.

### Type

- Set everything in BC Sans (`--font-sans`), the B.C. Government typeface, falling back to Noto Sans. The page ships Regular and Bold.
- Use `display` (32px bold) once per page for the title, then `heading` (h2), and `subheading` (h3) for card and callout titles. `app-title` names the service in the header.
- Use `body` (16/1.5) by default, `body-sm` (15px) inside cards and definition lists, and `hint` (14px, `text-secondary`) under fields and titles. A `lede` paragraph sits under the title, at most `measure` (760px) wide.
- Use `--font-mono` for `code` (14px: routes, ids) and `log` (13px: request lines, JSON).
- Labels and buttons are bold (`label`). No italic in the UI.

### Layout and spacing

- Structure every screen the same way: AppHeader, SectionNav, then `main` at most `page-max` (1100px) wide with `space-6` gutters, and the Footer `space-12` below.
- Use the spacing steps `space-1` to `space-12` (4 to 48px). Cards pad `space-4` by `space-5`, and cards sit `space-4` apart. Leave `space-8` above a new section.
- One radius, `radius` (4px), on every button, field, card, callout, badge and popover. Bars run square (`radius-none`).
- Borders: `border-hairline` outlines cards and rows, `border-control` draws buttons and focus, `border-bar` the gold rules and the active nav underline, and `border-rule` callout and urgent-card rules.
- Elevation: cards are flat and outlined. Only the header (`shadow-header`) and popovers (`shadow-popover`) cast shadows.

### States and motion

- Focus: a 2px solid `focus` outline, offset 2px, on every interactive element. It holds 3:1 or better on every surface in both themes.
- Hover: buttons fill with `primary-hover`; links lose their underline; nav items show a `border` underline.
- Disabled: 60% opacity, with a not-allowed cursor.
- Selected: `aria-pressed` or `aria-current`, shown with a `primary` outline or underline plus `surface-info` or bold text.
- There is no motion. State changes are instant.

### Iconography

- There is no icon set. Use words, and the status dot in RouteRow. If icons are added later, choose one outline set and record it here.

### Logo

- Use the Government of British Columbia logo, the positive, horizontal version in `src/app/scenarios/assets/ui/`, at `logo-height` (56px) in the AppHeader, with the alt text "Government of British Columbia". Don't recolour, crop or redraw it.
- There is no reversed logo here, so the dark AppHeader puts the positive logo on a white plate.

### Components

- **App frame:** AppHeader, SectionNav, Footer.
- **Actions and input:** Button (`primary`, `secondary`), TextField, Pagination.
- **Display:** Callout (`info`, `warn`, `danger`, `success`), Card, Badge.
- **Fake controls:** ClientPicker, RouteRow, LogList.
