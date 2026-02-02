# Performance measurements

Budgets are in the spec, section 18. Every measurement is recorded here (D45).

## UI package (`@neuralfeed/ui`), 2026-12-19

Measured with esbuild 0.28 (minified ESM, React external, gzip -9), on the whole entry point.
A route pays only for what it imports.

| Entry | Gzipped |
|---|---|
| `@neuralfeed/ui` (every primitive, icon and mark) | 64.8 kB |
| `@neuralfeed/ui/charts` (all charts with d3-scale and d3-shape) | 23.8 kB |
| `@neuralfeed/ui/styles.css` (tokens, base, components, layout; fonts not counted) | 10.5 kB |

**Choices made from these numbers.**
- **No Motion in the package.** `motion/react` added about 45 kB gzipped to every route for three
  effects: the segmented indicator, toast entry and exit, and reduced-motion detection. They are CSS
  now, on the motion tokens (`--ease-spring`, `--duration-base`, `--duration-slow`), and
  `matchMedia`. The spec rule "prefer CSS and the platform over JavaScript" decides it; D37 still
  allows Motion in a screen that needs a layout animation, loaded with that screen.
- **No value imports from `@neuralfeed/core/domain` or `rollup/clock`.** Both build zod schemas
  on import, which put about 50 kB gzipped of zod on every route. The UI copies the mode list and
  the default bedtime, and `modes.test.ts` and `charts.test.tsx` check them against the core.
- **Desktop app marks in their own module** (`marks/AppTile.tsx`), so the extension never loads them.
- **Charts are a separate entry** (`@neuralfeed/ui/charts`), so routes can load them lazily.
