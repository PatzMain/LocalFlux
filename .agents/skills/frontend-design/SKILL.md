---
name: frontend-design
description: Guidance for building distinctive, production-grade frontend interfaces with superior code quality, shadcn-grade architecture, official SVG brand assets, semantic color palettes, and clean vertical layouts.
---

# Universal Frontend Design & Code Quality Standard

Approach every user interface task as a Principal Frontend Engineer and Design Lead. Reject generic, machine-generated templates ("AI slop") in favor of distinctive aesthetic craftsmanship, accessible touch ergonomics, and resilient component architecture.

This standard is **universal and project-agnostic**, designed to guide AI agents and developers across any modern frontend stack (React, Next.js, Vite, Vue, Svelte, Tailwind CSS).

---

## 1. Phase 0: Grounding & Aesthetic Thesis

Before writing a single line of markup or CSS, ground the interface in the concrete reality of the product:

### A. Establish Domain & Purpose
- **Identify the Subject & Audience**: Who is the user? A pediatric nurse, a quantitative trader, an indie musician, or a DevOps engineer? Visual vernacular emerges from the domain's tools and environment.
- **Formulate an Intentional Aesthetic Direction**: Commit to a deliberate personality:
  - *Technical Precision*: Dense data grids, monospace accents, high-contrast borders, muted telemetry.
  - *Warm Editorial*: Generous line heights, sophisticated neutral backgrounds, high-contrast typography, restrained warm accents.
  - *Tactile SaaS*: Clean elevated surfaces, subtle border illumination, crisp active press states.
  - *Vibrant / Consumer*: High-contrast focal moments, fluid micro-interactions, bold iconography.
- **Never Default to "AI Baseline"**: The generic "purple-gradient-on-white SaaS landing page" is the hallmark of unthinking generation.

### B. Realistic Domain Copy & Stress Testing
- **Ban Generic Placeholder Copy**: Never write *"Empower your next-gen workflows with seamless insights"*. Write authentic domain copy (e.g., *"Rebasing `feat/audio-pipeline` onto `main` (4 commits ahead)"*).
- **Defensive Data Testing**: Test UI components against realistic data variations:
  - Short strings: *"Go"*
  - Typical strings: *"Payment Processing Service"*
  - Stress-test strings: *"Enterprise Multi-Tenant Authentication Proxy Gateway (US-East-1)"*
  - Missing or null data fields.

---

## 2. The Anti-AI-Slop Canon

Modern models exhibit identifiable design clichés. Actively eliminate them:

| AI Slop Anti-Pattern | Why It Breaks the Interface | Professional Production Standard |
| :--- | :--- | :--- |
| **Decorative Rainbow Gradients** | Slapping purple-to-indigo or cyan gradients on cards and body text creates visual noise and cheapens the product. | **Grounded Neutral Surfaces**: Use solid or subtle translucent surfaces (`background`, `surface`, `border`) with at most 1–2 intentional accent moments. Gradients are reserved strictly for recognized master brand identity. |
| **Subheading Bloat** | Stacking uppercase kickers, tags, and repetitive subtitles (`<h3>` "Projects" $\rightarrow$ `<p>` "Manage your projects here") clutters the hierarchy. | **Visual Rhythm**: Let whitespace, surface elevation, typography weight, and spatial grouping convey structure without redundant explanatory prose. |
| **Horizontal Scroll Carousels** | Lazy `overflow-x-auto` card strips hide content, fail touch ergonomics on mobile, and create annoying trackpad friction on desktop. | **Vertical Responsive Grids**: Clean auto-wrapping flex containers and auto-fit/auto-fill CSS grids adapting smoothly across all viewports. |
| **Fake Sequential Numbering (`01`, `02`)** | Placing numbered markers on feature lists that have no temporal sequence looks artificial. | **Content-Driven Hierarchy**: Only use numbered indicators if the content is a genuine chronological workflow, timeline, or wizard. |
| **Single-Word Italic / Accent Spoilers** | Highlighting a single word in a headline with italic, color, or a gradient (e.g., *"Build apps **faster**"*) reads as an AI marketing template. | **Unified Headings**: Keep headlines unified in color and weight. Express emphasis through crisp, authentic copywriting. |
| **Hallucinated Brand Logos** | Guessing SVG paths or substituting generic star/circle icons for real brands destroys user trust. | **Verified Official SVGs**: Exact, mathematically verified vector paths with official `viewBox` and `currentColor` (see Official Brand SVG Library below). |
| **Washed-Out Low-Contrast Text** | Using `text-gray-400` on white or `text-zinc-600` on dark backgrounds causes severe readability failure. | **Guaranteed WCAG AA/AAA Contrast**: Primary text $\ge 7:1$ (AAA); secondary metadata $\ge 4.5:1$ (AA). |

---

## 3. Layout & Spatial Geometry

### A. Zero Horizontal Scroll Views
- **Strict Rule**: Core content must **never** be trapped in horizontal scroll carousels (`overflow-x-auto`, `whitespace-nowrap`).
- *Permitted Exceptions*: Dense multi-column data tables, code block diff viewers, and wide financial spreadsheets where users explicitly expect horizontal panning.
- **Universal Vertical Responsive Blueprint**:
  - Always default to auto-wrapping or responsive grid structures:
  - Mobile ($\le 640\text{px}$): 1 column (`grid-cols-1`).
  - Tablet ($641\text{px} - 1024\text{px}$): 2 columns (`sm:grid-cols-2`).
  - Desktop ($\ge 1024\text{px}$): 3 columns (`lg:grid-cols-3` or `xl:grid-cols-4`).

### B. Defensive Flexbox (The `min-w-0` Rule)
In CSS Flexbox, flex items default to `min-width: auto`. This means a child element with long text will refuse to shrink below its content size, **blowing out the container and causing unwanted page-wide horizontal scrolling**.
- **Fix**: Whenever a flex container holds text, badges, or titles, always add `min-w-0` to the flex child:
```tsx
{/* Parent flex container */}
<div className="flex items-center gap-3">
  {/* Left Icon (Fixed) */}
  <div className="size-8 shrink-0 rounded-lg bg-surface flex items-center justify-center">
    <FolderIcon className="size-4 text-foreground-muted" />
  </div>

  {/* Content Container (MUST have min-w-0 for truncate to work!) */}
  <div className="flex-1 min-w-0">
    <h3 className="text-sm font-medium text-foreground truncate">
      {project.veryLongRepositoryName}
    </h3>
    <p className="text-xs text-foreground-muted line-clamp-1">
      {project.description}
    </p>
  </div>
</div>
```

### C. Less Subheadings & Spatial Restraint
- Do not repeat titles in explanatory subtitles.
- If status or counts are needed, use a compact pill badge alongside the header rather than adding an extra row of descriptive text.
- Use spacing tokens (`space-y-6`, `gap-4`) to separate content groups rather than inserting decorative dividers and redundant labels.

---

## 4. Typography & Numerical Precision

Typography carries the entire voice of the application. Treat it with typographic rigor:

### A. Optical Letter-Spacing (Tracking) Formula
- **Large Display & Headings ($\ge 24\text{px}$ / `text-2xl`+)**: Apply `tracking-tight` (`-0.025em`) or `tracking-tighter` (`-0.05em`) with `leading-tight`. Tighter tracking gives large type authority and cohesion.
- **Standard Body Text ($14\text{px} - 16\text{px}$)**: Use default tracking (`tracking-normal`) with generous line-height (`leading-relaxed` / 1.5–1.6) for readability.
- **Small Metadata & Badges ($\le 12\text{px}$ / `text-xs`)**: When using uppercase or micro-labels, apply `tracking-wider` (`+0.05em`) or `tracking-widest` (`+0.1em`) with `font-semibold` to maintain optical clarity.

### B. Monospace & Tabular Numbers
- For any numerical data—counters, currency, latency, timestamps, percentages, and table cells—always specify:
  ```css
  font-variant-numeric: tabular-nums;
  ```
  In Tailwind: `font-mono tabular-nums` or `tabular-nums`.
- *Why*: Proportional numbers cause horizontal layout jitter whenever digits increment (e.g., `1` is narrower than `8`). Tabular numbers ensure fixed-width column stability.

### C. Prose Line Length
- Never allow body text to stretch across the full width of an ultra-wide monitor.
- Cap readable text at `max-w-prose` (60–75 characters per line):
  ```tsx
  <p className="text-sm text-foreground-muted leading-relaxed max-w-prose">
    {article.summary}
  </p>
  ```

---

## 5. Built-in Official Brand SVG Library

When rendering brand logos, **never approximate or hallucinate paths**. Sourced directly from verified vector databases (Simple Icons), here is a ready-to-use registry of official brand SVGs formatted with exact `viewBox`, `fill="currentColor"`, and accessibility attributes:

```tsx
import * as React from 'react';

type SvgProps = React.SVGProps<SVGSVGElement>;

/** Official GitHub Brand Icon */
export const GitHubIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="GitHub" className={className} {...props}>
    <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
  </svg>
);

/** Official Google Brand Icon */
export const GoogleIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="Google" className={className} {...props}>
    <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z" />
  </svg>
);

/** Official Apple Brand Icon */
export const AppleIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="Apple" className={className} {...props}>
    <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.64-.78 1.08-1.86.96-2.95-1 .04-2.14.67-2.81 1.45-.58.68-1.1 1.77-.96 2.84 1.11.09 2.18-.56 2.81-1.34z" />
  </svg>
);

/** Official Discord Brand Icon */
export const DiscordIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="Discord" className={className} {...props}>
    <path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994.021-.041.001-.09-.041-.106a13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.929 1.793 8.18 1.793 12.061 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.894.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.028zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z" />
  </svg>
);

/** Official X (formerly Twitter) Brand Icon */
export const XIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="X" className={className} {...props}>
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
  </svg>
);

/** Official Stripe Brand Icon */
export const StripeIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="Stripe" className={className} {...props}>
    <path d="M13.976 9.15c-2.172-.806-3.356-1.426-3.356-2.409 0-.831.683-1.305 1.901-1.305 2.227 0 4.515.858 6.09 1.631l.89-5.494C18.252.975 15.697.355 12.392.355 6.84.355 2.97 3.267 2.97 8.016c0 5.433 7.028 6.09 7.028 9.213 0 1.077-.922 1.631-2.274 1.631-2.613 0-5.467-1.282-7.291-2.434l-.903 5.568c1.996 1.091 5.342 1.838 8.84 1.838 5.827 0 9.882-2.734 9.882-7.854 0-5.87-7.276-6.495-7.276-9.828z" />
  </svg>
);

/** Official Figma Brand Icon */
export const FigmaIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="Figma" className={className} {...props}>
    <path d="M15.333 0H8.667C6.827 0 5.333 1.493 5.333 3.333c0 1.84 1.494 3.334 3.334 3.334h6.666c1.84 0 3.334-1.494 3.334-3.334C18.667 1.493 17.173 0 15.333 0zM8.667 6.667C6.827 6.667 5.333 8.16 5.333 10c0 1.84 1.494 3.333 3.334 3.333h3.333V6.667H8.667zM12 13.333H8.667C6.827 13.333 5.333 14.827 5.333 16.667c0 1.84 1.494 3.333 3.334 3.333 1.84 0 3.333-1.493 3.333-3.333v-3.334zM15.333 6.667H12v6.666h3.333c1.84 0 3.334-1.493 3.334-3.333 0-1.84-1.494-3.333-3.334-3.333zM15.333 13.333c-1.84 0-3.333 1.494-3.333 3.334 0 1.84 1.493 3.333 3.333 3.333 1.84 0 3.334-1.493 3.334-3.334 0-1.84-1.494-3.334-3.334-3.334z" />
  </svg>
);

/** Official OpenAI Brand Icon */
export const OpenAIIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="0 0 24 24" fill="currentColor" role="img" aria-label="OpenAI" className={className} {...props}>
    <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.674 8.105v-5.678a.79.79 0 0 0-.409-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l2.02-1.163a.08.08 0 0 1 .073 0l4.833 2.791a.791.791 0 0 0 .795 0l4.833-2.79a.08.08 0 0 1 .073 0l2.02 1.163a.08.08 0 0 1 0 .074l-4.833 2.79a.791.791 0 0 0-.795 0l-4.833-2.79a.08.08 0 0 1 0-.074z" />
  </svg>
);

/** Official React Brand Icon */
export const ReactIcon = ({ className, ...props }: SvgProps) => (
  <svg viewBox="-11.5 -10.23174 23 20.46348" fill="currentColor" role="img" aria-label="React" className={className} {...props}>
    <circle cx="0" cy="0" r="2.05" />
    <g stroke="currentColor" strokeWidth="1" fill="none">
      <ellipse rx="11" ry="4.2" />
      <ellipse rx="11" ry="4.2" transform="rotate(60)" />
      <ellipse rx="11" ry="4.2" transform="rotate(120)" />
    </g>
  </svg>
);
```

---

## 6. Color Architecture & The 60-30-10 Rule

Color establishes mood, structure, and focal gravity. Use the **60-30-10 distribution principle**:

1. **60% Dominant Neutral (Canvas & Background)**:
   - Sets the atmosphere.
   - *Dark themes*: Deep slate, obsidian, or true OLED black (`#000000`, `hsl(240 10% 4%)`).
   - *Light themes*: Crisp, clean off-white or porcelain (`hsl(0 0% 100%)`, `hsl(240 5% 98%)`).
2. **30% Structural Contrast (Surfaces, Cards, Borders, Text)**:
   - Delimits hierarchy. Cards, elevated panels, subtle hairline borders (`border-white/10` or `border-zinc-200`), primary headings, and secondary text.
3. **10% Intentional Accent (Focal Target)**:
   - Primary action buttons, active navigation indicators, key metrics, and live status badges.
   - **Restraint Rule**: Limit accents to 1 primary hue per view. A page with green, orange, purple, and blue buttons simultaneously is visual chaos.

### Universal Semantic Token Contract
Bind your CSS / Tailwind styling to semantic design tokens rather than scattering arbitrary hex codes:

```css
:root {
  /* Canvas */
  --background: 240 10% 3.9%;
  --foreground: 0 0% 98%;

  /* Structural Surfaces */
  --card: 240 10% 3.9%;
  --card-foreground: 0 0% 98%;
  --popover: 240 10% 3.9%;
  --popover-foreground: 0 0% 98%;

  /* Actions & Accents */
  --primary: 262 83% 58%;
  --primary-foreground: 0 0% 100%;
  --secondary: 240 3.7% 15.9%;
  --secondary-foreground: 0 0% 98%;

  /* Utility & Feedback */
  --muted: 240 3.7% 15.9%;
  --muted-foreground: 240 5% 64.9%;
  --accent: 240 3.7% 15.9%;
  --accent-foreground: 0 0% 98%;
  --destructive: 0 62.8% 30.6%;
  --destructive-foreground: 0 0% 98%;

  /* Boundaries & Rings */
  --border: 240 3.7% 15.9%;
  --input: 240 3.7% 15.9%;
  --ring: 240 4.9% 83.9%;
  --radius: 0.75rem;
}
```

---

## 7. Universal shadcn-Grade Component Architecture

Components must be modular, strongly typed, and resilient to missing third-party packages.

### A. The Zero-Dependency `cn()` Helper
When creating components, do not assume `clsx` or `tailwind-merge` are installed. Use this robust, zero-dependency helper:

```ts
/** Lightweight zero-dependency class merger. Works in any TypeScript project out-of-the-box. */
export function cn(...classes: (string | undefined | null | false)[]): string {
  return classes.filter(Boolean).join(' ');
}
```
*(If the project already includes `clsx` and `tailwind-merge`, agents may import from the project's `@/lib/utils` or `src/lib/utils` directly).*

### B. Dual-Standard Variant Composition

#### Standard 1: Zero-Dependency Typed Record Pattern (Compiles Everywhere)
```tsx
import * as React from 'react';

const BUTTON_VARIANTS = {
  primary: 'bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm border border-transparent',
  secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80 border border-border',
  outline: 'bg-transparent text-foreground border border-border hover:bg-muted/50',
  ghost: 'bg-transparent text-foreground-muted hover:text-foreground hover:bg-muted/50 border border-transparent',
  destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sm',
} as const;

const BUTTON_SIZES = {
  sm: 'text-xs px-3 py-1.5 rounded-lg gap-1.5 min-h-[36px]',
  md: 'text-sm px-4 py-2 rounded-xl gap-2 min-h-[44px]',
  lg: 'text-base px-5 py-2.5 rounded-xl gap-2.5 min-h-[48px]',
  icon: 'p-2 rounded-lg size-10 items-center justify-center min-h-[40px] min-w-[40px]',
} as const;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof BUTTON_VARIANTS;
  size?: keyof typeof BUTTON_SIZES;
  isLoading?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'primary', size = 'md', isLoading, disabled, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        type="button"
        className={cn(
          "inline-flex items-center justify-center font-medium transition-all duration-150 select-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
          "active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
          BUTTON_VARIANTS[variant],
          BUTTON_SIZES[size],
          className
        )}
        disabled={disabled || isLoading}
        {...props}
      >
        {isLoading && (
          <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent mr-2" />
        )}
        {children}
      </button>
    );
  }
);
Button.displayName = 'Button';
```

#### Standard 2: `cva` Pattern (For projects with `class-variance-authority`)
If `class-variance-authority` is confirmed in `package.json`:
```tsx
import { cva, type VariantProps } from 'class-variance-authority';

export const cardVariants = cva(
  "rounded-xl border bg-card text-card-foreground transition-all duration-150",
  {
    variants: {
      elevation: {
        flat: "border-border shadow-none",
        raised: "border-border/80 shadow-md hover:border-border hover:shadow-lg",
        interactive: "border-border hover:border-ring hover:bg-muted/30 cursor-pointer active:scale-[0.99]",
      },
    },
    defaultVariants: {
      elevation: "flat",
    },
  }
);
```

### C. The 4 Mandatory UI States
Every user interface component must account for all 4 lifecycle states:
1. **Loading State**: Render structural pulse skeletons (`animate-pulse bg-muted/60 rounded`) matching the exact proportions of expected content. Eliminate layout shift.
2. **Empty State**: Friendly, non-intrusive vector icon, clear 1-line title, concise explanation, and an immediate primary CTA button.
3. **Error State**: Inline non-blocking card with readable error explanation and a direct 1-tap "Retry" button.
4. **Active / Interactive State**: Immediate micro-feedback on hover, focus ring (`focus-visible:ring-2`), and active press compression (`active:scale-[0.98]`).

---

## 8. Mobile & Touch Ergonomics

Modern web applications run on phones, tablets, and touchscreens. Every interface must obey core ergonomic physical laws:

### A. Minimum 44×44px Touch Targets (Apple HIG & WCAG 2.2)
- Human fingers have a contact patch of 7–10mm.
- Any clickable button, tab, kebab menu, or toggle must provide a minimum bounding box of **$44\times 44\text{px}$** (`min-h-[44px] min-w-[44px]`).
- If an icon glyph is small (`size-4` or 16px), wrap it in at least `p-3` or `size-11` container to ensure effortless mobile tapping.

### B. Form Inputs $\ge 16\text{px}$ (Prevent iOS Viewport Zoom)
- On iOS Mobile Safari and WebViews, focusing any `<input>`, `<textarea>`, or `<select>` with a `font-size` below $16\text{px}$ (`text-sm` is 14px) forces an automatic browser viewport zoom.
- This breaks the screen layout and disorients the user.
- **Rule**: All mobile form inputs must be styled with `text-base` ($16\text{px}$):
  ```tsx
  <input
    type="text"
    className="w-full text-base sm:text-sm px-3.5 py-2.5 rounded-xl bg-surface border border-border ..."
  />
  ```

### C. Safe Area Insets
- Account for device hardware notches, rounded corners, and home indicator bars:
  ```css
  padding-top: max(1rem, env(safe-area-inset-top));
  padding-bottom: max(1rem, env(safe-area-inset-bottom));
  ```

---

## 9. Pre-Delivery Execution Checklist

Before concluding any frontend design or component generation, verify against this 8-point checklist:

- [ ] **1. Domain Grounding**: Did you commit to a cohesive visual direction and write authentic, domain-accurate copy (no generic SaaS fluff)?
- [ ] **2. Anti-Slop Audit**: Are there zero unmotivated decorative gradients, zero single-word italics, zero redundant subheadings, and zero fake numbered markers?
- [ ] **3. Zero Horizontal Overflow**: Is all content arranged in responsive vertical grids (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-3`), avoiding `overflow-x-auto` card carousels?
- [ ] **4. Defensive Flexbox**: Do all flex children containing text or titles include `min-w-0` to ensure truncation works without blowing out the container?
- [ ] **5. Numerical Stability**: Are financial figures, timers, counters, and metrics formatted with `tabular-nums`?
- [ ] **6. Exact Brand SVGs**: Are all brand logos rendered using exact official vector paths with correct `viewBox` and `currentColor`?
- [ ] **7. Touch Ergonomics**: Do interactive targets meet the $\ge 44\times 44\text{px}$ touch target guideline, and are mobile inputs $\ge 16\text{px}$ to prevent iOS zoom?
- [ ] **8. Compilation & State Safety**: Does the code compile without missing dependencies, and are loading skeletons and empty states properly handled?
