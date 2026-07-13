# CTRLPaste interface system

This frontend extends the supplied CTRLPaste reference artwork. It intentionally keeps the product neutral and compact: blue identifies the active or progressing state; it does not become the page background or a decorative gradient.

## Visual language extracted from the references

- **Brand contrast:** black/near-black wordmark and controls with the exact cobalt accent used only for `Paste`, the `V`, primary controls, active navigation, and progress.
- **Color:** ink `#111111`, cobalt `#2563EB`, blue tint `#DBEAFF`, neutrals `#0F172A`, `#334155`, `#64748B`, `#94A3B8`, `#E2E8F0`, and `#F8FAFC`.
- **Type:** Inter. Display 56/64px 700, H1 36/44px 600, H2 28/36px 600, H3 20/28px 600, H4/body lead 16/24px, body 14/20px, small 12/16px, caption 11/14px.
- **Spacing:** a strict 4px base expressed primarily in 8px increments (`4, 8, 12, 16, 24, 32, 40, 48, 64`).
- **Shape:** a radius ladder of `4, 8, 12, 16, 20, 24, 32px`; standard controls use 8px, content cards use 12px, device/illustration surfaces can use 16–24px.
- **Elevation:** no shadow on default fields. Elevated content uses low-opacity diffuse neutral shadow; hover adds a little definition instead of dramatic motion.
- **Motion:** 200ms color/border/opacity transitions and a short 220ms modal transition, all reduced for `prefers-reduced-motion`.

## Reusable tokens

All runtime tokens live in `app/globals.css` as CSS custom properties. Primitive values mirror the supplied boards; semantic aliases are the only tokens components should consume.

- **Color primitives:** brand blue, blue tint, the six official neutral steps, ink, and the five semantic colors.
- **Semantic roles:** canvas, surface, muted surface, primary/secondary/muted text, border, strong border, focus, success, warning, danger, and violet.
- **Spacing:** `0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128px`.
- **Radius:** `4, 8, 12, 16, 20, 24, 32px`; controls use 8px, cards 12px, panels 16px.
- **Elevation:** none, XS `0 1px 2px / 5%`, SM `0 2px 4px / 8%`, MD `0 4px 12px / 8%`, LG `0 12px 24px / 10%`, XL `0 24px 48px / 12%`.
- **Motion foundation:** 160ms, 220ms, and 280ms durations with one shared standard easing curve; reduced-motion removes non-essential movement.

## Component inventory

- `CtrlPasteLogo` — wordmark and scalable mark, derived from the icon construction in the supplied artwork.
- `Button`, `IconButton`, `Card`, `StatusBadge`, `ProgressBar`, `Dialog` — the foundations used throughout pages.
- `Sidebar`, `Topbar`, `UploadDropzone`, `UploadRow`, `ClipboardCard`, `HistoryTimeline`, `SettingsPage`, and `CommandPalette` — product-level components.

## Accessibility commitments

- Native buttons and inputs, logical landmark navigation, and a skip link.
- Focus-visible cobalt rings, 44px touch targets for icon controls, descriptive `aria-label`s, and live toast announcements.
- Keyboard support for the command palette (`Ctrl/Cmd + K`) and dialogs (escape to close).
- Motion respects `prefers-reduced-motion`.
