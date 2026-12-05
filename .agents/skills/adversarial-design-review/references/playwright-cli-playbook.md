# `playwright-cli` Capture & Exploratory Telemetry Playbook

This playbook standardizes **Stage 1 (Live Browser Evidence Pack)** so every evaluator inspects identical, reproducible visual and geometric evidence without wasting tokens on raw HTML dumps.

---

## 1. Standard Viewport Matrix

Always test at least **Desktop** and **Laptop** on every primary route; include **Tablet** and **Mobile** on core/responsive routes:

| Label | Dimensions | Why It Matters |
|---|---|---|
| `1440` (Desktop) | `1440×900` | Primary workspace canvas; exposes excess whitespace, broken max-width centering, weak hierarchy. |
| `1280` (Laptop) | `1280×800` | **Highest-yield breakpoint for SaaS / accounting UIs** — where sidebars + filter bars + dense financial tables start colliding, clipping, or forcing ugly horizontal scroll. |
| `768` (Tablet) | `768×1024` | Exposes sidebar collapse failures, overlapping toolbars, and squeezed cards. |
| `390` (Mobile) | `390×844` | Exposes horizontal overflow, cramped touch targets (`<24px`), unscrollable tables, and header collisions. |

---

## 2. Session Setup & Auth Persistence

Keep a single named `playwright-cli` session alive so cookies/localStorage persist across routes without re-authenticating on every call:

```bash
# Open target app in a named persistent session
playwright-cli -s=ui-audit open http://localhost:3000

# If auth storageState already exists (never hardcode passwords in prompts):
playwright-cli -s=ui-audit state-load ./auth-state.json
playwright-cli -s=ui-audit goto http://localhost:3000/dashboard

# If the user signs in manually once in headed mode:
# playwright-cli -s=ui-audit open http://localhost:3000 --headed
# (user signs in) -> playwright-cli -s=ui-audit state-save ./auth-state.json
```

*(Ensure any saved `auth-state.json` is gitignored and never copied into public reports.)*

---

## 3. Route Capture Loop (Screenshots + Geometry + Logs)

For each route `<slug>` and viewport `<W>x<H>`:

```bash
OUT="<evidence-dir>"
mkdir -p "$OUT/screenshots" "$OUT/geometry" "$OUT/logs"

# 1. Resize viewport & navigate
playwright-cli -s=ui-audit resize 1440 900
playwright-cli -s=ui-audit goto "http://localhost:3000/<route>"

# 2. Take compact snapshot to get element refs (e1, e2, ...) & confirm page settled
playwright-cli -s=ui-audit snapshot

# 3. Capture BOTH above-the-fold (hires) AND full-page screenshots
playwright-cli -s=ui-audit screenshot --hires --filename="$OUT/screenshots/<slug>-1440-fold.png"
playwright-cli -s=ui-audit screenshot --full-page --filename="$OUT/screenshots/<slug>-1440-full.png"

# 4. Run deterministic DOM geometry probe (save JSON)
playwright-cli -s=ui-audit eval "$(cat .agents/skills/adversarial-design-review/scripts/dom-probe.mjs)" \
  > "$OUT/geometry/<slug>-1440.json"

# 5. Dump console errors & failed network requests
playwright-cli -s=ui-audit console error > "$OUT/logs/<slug>-console.txt"
playwright-cli -s=ui-audit network > "$OUT/logs/<slug>-network.txt"
```

Repeat steps 1–4 for `1280 800`, `768 1024`, and `390 844`.

> **Fallback if `playwright-cli eval` rejects large multiline snippets:** Run the script via a short one-shot Playwright Node runner or `agent-browser eval`, passing `scripts/dom-probe.mjs` as a file read in Node and invoking `await page.evaluate(probeSource)`.

---

## 4. Mandatory Interactive State Captures

Static initial loads hide half of all real UI bugs. Actively trigger and screenshot at least these states per core feature surface:

1. **Primary Modal / Drawer Open:** Click the main "New / Create / Edit" button, capture `<slug>-state-modal.png`, run `dom-probe.mjs`, press `Escape`, verify clean dismissal.
2. **Dropdown / Popover / Row Action Menu Open:** Click a filter dropdown or table row `...` menu; check for clipping inside `overflow-hidden` containers or z-index collisions under sticky headers.
3. **Form Validation / Error State:** Submit an empty or invalid form; screenshot error messaging (check for layout shift, raw backend error leaks, or unreadable red-on-dark contrast).
4. **Search / Filter / Sort / Empty State:** Type a nonsense filter query (`zzzz-no-match`) to inspect the empty state; click column headers to verify sort feedback and numeric alignment.
5. **Scrolled Sticky-Header Check:** Scroll a tall table/ledger down 600px (`playwright-cli -s=ui-audit mousewheel 0 600`) and screenshot `<slug>-state-scrolled.png` to catch transparent/colliding sticky headers or disappearing totals.
6. **Theme Toggle (if app supports Dark/Light):** Toggle theme and capture `<slug>-state-dark.png` (or `-light.png`) to catch hardcoded light-mode hexes, invisible borders, or washed-out badges.

---

## 5. Manifest Format (`manifest.json`)

Write a compact `manifest.json` summarizing the Evidence Pack so every Stage 2 evaluator can orient in one read:

```json
{
  "targetUrl": "http://localhost:3000",
  "capturedAt": "2026-12-02T16:00:00Z",
  "appType": "dense-saas-accounting",
  "designDocs": ["DESIGN.md"],
  "routes": [
    {
      "slug": "ledger",
      "url": "http://localhost:3000/ledger",
      "screenshots": [
        "screenshots/ledger-1440-fold.png",
        "screenshots/ledger-1440-full.png",
        "screenshots/ledger-1280-fold.png",
        "screenshots/ledger-state-modal.png",
        "screenshots/ledger-state-scrolled.png"
      ],
      "geometry": ["geometry/ledger-1440.json", "geometry/ledger-1280.json"],
      "consoleErrors": 2,
      "failedRequests": 0,
      "probeHighlights": {
        "horizontalOverflow": true,
        "clippedTextCount": 4,
        "overlapCount": 1,
        "wrappedNumbers": 6
      }
    }
  ]
}
```

---

## 6. Clean Teardown

Always close the browser session at the end of Stage 1 (or Stage 2 if Evaluator E2 runs live exploratory clicks):

```bash
playwright-cli -s=ui-audit close
```
