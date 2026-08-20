# Design Tokens

Token reference for **Algo Insight**. Use utility classes and CSS variables — never raw values.

## Colors

Apply with any color utility: `bg-<name>`, `text-<name>`, `border-<name>`, `ring-<name>`, `divide-<name>`, etc.

| Name | CSS variable |
|---|---|
| `background` | `--background` |
| `foreground` | `--foreground` |
| `bg-primary` | `--bg-primary` |
| `bg-secondary` | `--bg-secondary` |
| `card-bg` | `--card-bg` |
| `border-color` | `--border-color` |
| `primary` | `--primary` |
| `primary-foreground` | `--primary-foreground` |
| `secondary` | `--secondary` |
| `secondary-foreground` | `--secondary-foreground` |
| `accent` | `--accent` |
| `destructive` | `--destructive` |
| `destructive-foreground` | `--destructive-foreground` |
| `gain` | `--gain` |
| `gain-foreground` | `--gain-foreground` |
| `loss` | `--loss` |
| `loss-foreground` | `--loss-foreground` |
| `warning` | `--warning` |
| `chart-bg` | `--chart-bg` |
| `panel-header` | `--panel-header` |

## Typography

Typography classes (`font-*` for families, `text-*` for sizes):

| Class | CSS variable |
|---|---|
| `text-primary` | `--text-primary` |
| `text-secondary` | `--text-secondary` |

## Spacing

Apply with any spacing utility: `p-<name>`, `m-<name>`, `gap-<name>`, `space-<name>`, `w-<name>`, `h-<name>`, etc.

| Name | CSS variable |
|---|---|
| — | `--app-safe-area-inset-top` |
| — | `--app-safe-area-inset-right` |
| — | `--app-safe-area-inset-bottom` |
| — | `--app-safe-area-inset-left` |

## Border Radius

Border-radius classes:

| Class | CSS variable |
|---|---|
| `rounded` | `--radius` |

## Other

Reference via `var(--name)` in inline styles or CSS.

| CSS variable |
|---|
| `--ease-material` |
| `--ease-material-decel` |
| `--ease-material-accel` |
| `--ease-out-soft` |
| `--ease-out-snap` |

