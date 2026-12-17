# Design: JN PLAY

The locked system. Every Hallmark run reads this first and pages share it. Change it on purpose; the file is the rule.

## System
- Genre: editorial
- Shape of the first page: app screen
- Theme: custom (vibe: "Grid Swiss ink and fields, Refract Funnel type, high-contrast mobile stage")
- Axes: light/grotesk-sans/cool · posture: full-palette

## Tokens
`tokens.css` is the source of truth. The roles:
```css
:root {
  --color-paper: oklch(97.5% 0.005 90);
  --color-paper-2: oklch(94.2% 0.006 90);
  --color-paper-3: oklch(90.5% 0.008 90);
  --color-ink: oklch(19% 0.022 266);
  --color-ink-2: oklch(31% 0.02 266);
  --color-muted: oklch(45% 0.016 266);
  --color-rule: oklch(86% 0.008 90);
  --color-accent: oklch(44% 0.2 266);
  --color-accent-ink: oklch(97.5% 0.005 90);
  --color-focus: oklch(46% 0.2 266);
  --color-field: oklch(44% 0.2 266);
  --color-field-ink: oklch(97.5% 0.005 90);
  --color-mark: oklch(57% 0.215 29);
  --color-mark-ink: oklch(97.5% 0.005 90);
  --font-display: "Funnel Display", ui-sans-serif, system-ui, sans-serif;
  --font-body: "Funnel Sans", ui-sans-serif, system-ui, sans-serif;
  --font-outlier: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  --radius-card: 4px;
  --radius-pill: 999px;
  --rule-hair: 1px;
  --shadow-card: none;
}
```
Stage Mode uses dedicated dark blue-black tokens derived in hue 266 (`--color-stage-bg: oklch(12% 0.024 266)`, `--color-stage-ink: oklch(97.5% 0.005 90)`, `--color-stage-chord: oklch(81% 0.13 245)`) with a 1-tap daylight toggle to paper light.

## Controls
- Primary: solid `--color-ink` fill with `--color-paper` text · `--radius-inner` (`4px`) · `44px` minimum mobile hit target (`48px` on stage thumb controls)
- Secondary: transparent fill over `1px` `--color-rule` border, hover `--color-paper-2`
- Danger: transparent fill over `1px` `--color-mark` border and `--color-mark` ink

## Motion
- Character: brisk state transitions (`--dur-micro` `120ms`, `--dur-short` `220ms`) on `--ease-out` for `transform`, `opacity`, `background-color`, `border-color`, `color`; under `prefers-reduced-motion: reduce` everything ends at once.

## Exports
`src/styles/tokens.css`, `src/styles/base.css`, `src/styles/variables.css`, `src/styles/global.css`, and `src/styles/layout.css`.
