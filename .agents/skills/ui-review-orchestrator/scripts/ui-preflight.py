#!/usr/bin/env python3
"""Zero-dependency Stage 0 preflight scanner for ui-review-orchestrator.

Runs BEFORE any LLM reviewer sub-agents so every reviewer receives deterministic
evidence (file counts, recommended fan-out tier, pattern hits, and computed
OKLCH/hex WCAG 2.x contrast + sRGB gamut checks) in <1s.

Usage:
  python3 .agents/skills/ui-review-orchestrator/scripts/ui-preflight.py <path-to-src> [path-to-globals.css]
"""

import math
import os
import re
import sys

CHECKS = {
    "transition-all": (r"\btransition-all\b", "Unbounded transition-all (specify properties)"),
    "h-screen": (r"\b(?:md:|sm:|lg:|min-)?h-screen\b", "Use h-dvh / min-h-dvh instead of h-screen"),
    "vw-vh-units": (r"\b(?:100vw|90vh|100vh)\b", "Prefer 100%/100dvw and dvh over vw/vh"),
    "high-arbitrary-z": (r"z-\[(?:[6-9]\d|\d{3,})\]", "Arbitrary high z-index (use fixed scale)"),
    "window-confirm": (r"\bwindow\.(?:confirm|alert|prompt)\(", "Use AlertDialog / ConfirmDialog"),
    "raw-file-input": (r"<[Ii]nput[^>]*type=[\"']file[\"']", "Raw file input outside upload primitive"),
    "ring-diluted": (r"\b(?:ring-ring/\d+|outline-ring/\d+)\b", "Diluted focus ring (check >=3:1 WCAG 1.4.11)"),
    "ease-in-ui": (r"(?<!-)\bease-in\b(?!-out)|EASE_IN_", "ease-in on UI feels sluggish"),
    "truncate-balance": (r"truncate[^\"']*text-balance|text-balance[^\"']*truncate", "truncate nullifies text-balance"),
    "ascii-ellipsis": (r"placeholder=[\"'][^\"']*\.\.\.[\"']", "Use typographic ellipsis (…) instead of ..."),
    "radix-mix": (r"@radix-ui/", "Radix primitive import (check for Base UI consistency)"),
    "safe-area-uses": (r"env\(safe-area-inset-", "safe-area-inset usage (verify viewportFit: 'cover')"),
    "viewport-fit": (r"viewportFit\s*:\s*[\"']cover[\"']|viewport-fit=cover", "viewport-fit=cover declaration"),
    "motion-config": (r"<MotionConfig\b", "Root MotionConfig reducedMotion='user' presence"),
}


# --- Color math (Hex + OKLCH -> linear sRGB -> WCAG 2.x luminance) ---

def _srgb_to_lin(c: float) -> float:
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def _oklch_to_lin_srgb(L: float, C: float, h_deg: float) -> tuple[float, float, float]:
    h = math.radians(h_deg)
    a = C * math.cos(h)
    b = C * math.sin(h)
    l_ = L + 0.3963377774 * a + 0.2158037573 * b
    m_ = L - 0.1055613458 * a - 0.0638541728 * b
    s_ = L - 0.0894841775 * a - 1.2914855480 * b
    l = l_ ** 3
    m = m_ ** 3
    s = s_ ** 3
    r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s
    g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s
    bl = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
    return (r, g, bl)


def parse_color(val: str) -> tuple[tuple[float, float, float], float, bool] | None:
    """Return ((r_lin, g_lin, b_lin), alpha, out_of_srgb_gamut) or None."""
    v = val.strip()
    m_hex = re.fullmatch(r"#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})", v)
    if m_hex:
        h = m_hex.group(1)
        if len(h) == 3:
            h = "".join(ch * 2 for ch in h)
        r = _srgb_to_lin(int(h[0:2], 16) / 255.0)
        g = _srgb_to_lin(int(h[2:4], 16) / 255.0)
        b = _srgb_to_lin(int(h[4:6], 16) / 255.0)
        return ((r, g, b), 1.0, False)

    m_ok = re.fullmatch(
        r"oklch\(\s*([0-9.]+)(%?)\s+([0-9.]+)\s+([0-9.]+)(?:\s*/\s*([0-9.]+)(%?))?\s*\)",
        v,
    )
    if m_ok:
        L = float(m_ok.group(1))
        if m_ok.group(2) == "%":
            L /= 100.0
        C = float(m_ok.group(3))
        H = float(m_ok.group(4))
        alpha = 1.0
        if m_ok.group(5) is not None:
            alpha = float(m_ok.group(5))
            if m_ok.group(6) == "%":
                alpha /= 100.0
        rgb = _oklch_to_lin_srgb(L, C, H)
        oog = any(ch < -0.002 or ch > 1.002 for ch in rgb)
        clamped = tuple(max(0.0, min(1.0, ch)) for ch in rgb)
        return (clamped, alpha, oog)
    return None


def composite(fg: tuple[float, float, float], alpha: float, bg: tuple[float, float, float]) -> tuple[float, float, float]:
    return (
        fg[0] * alpha + bg[0] * (1.0 - alpha),
        fg[1] * alpha + bg[1] * (1.0 - alpha),
        fg[2] * alpha + bg[2] * (1.0 - alpha),
    )


def luminance(rgb: tuple[float, float, float]) -> float:
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]


def contrast_ratio(c1: tuple[float, float, float], c2: tuple[float, float, float]) -> float:
    l1, l2 = luminance(c1), luminance(c2)
    hi, lo = max(l1, l2), min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)


def extract_css_blocks(css_text: str) -> tuple[dict[str, str], dict[str, str]]:
    """Extract custom properties declared in :root and .dark blocks."""
    root_vars: dict[str, str] = {}
    dark_vars: dict[str, str] = {}
    for m in re.finditer(r"(:root|\.dark)\s*\{([^}]*)\}", css_text, re.S):
        target = root_vars if m.group(1) == ":root" else dark_vars
        for vm in re.finditer(r"(--[a-zA-Z0-9_-]+)\s*:\s*([^;]+);", m.group(2)):
            target[vm.group(1)] = vm.group(2).strip()
    return root_vars, dark_vars


def audit_tokens(css_path: str) -> None:
    if not os.path.isfile(css_path):
        return
    text = open(css_path, encoding="utf-8", errors="ignore").read()
    light, dark_delta = extract_css_blocks(text)
    dark = {**light, **dark_delta}

    print(f"\n--- Token Contrast & sRGB Gamut Audit ({css_path}) ---")
    for theme_name, tokens in [("light (:root)", light), ("dark (.dark)", dark)]:
        parsed = {}
        oog_list = []
        for k, v in tokens.items():
            p = parse_color(v)
            if p is not None:
                parsed[k] = p
                if p[2]:
                    oog_list.append(f"{k}={v}")

        pairs = [
            ("--foreground", "--background", 4.5, "text"),
            ("--muted-foreground", "--background", 4.5, "text"),
            ("--muted-foreground", "--muted", 4.5, "text"),
            ("--ring", "--background", 3.0, "focus-ring"),
            ("--ui-text", "--ui-surface", 4.5, "text"),
            ("--ui-text-muted", "--ui-surface", 4.5, "text"),
            ("--ui-text-muted", "--ui-sunken", 4.5, "text"),
            ("--ui-good", "--ui-good-tint", 4.5, "text"),
            ("--ui-bad", "--ui-bad-tint", 4.5, "text"),
        ]
        fails = []
        for fg_k, bg_k, min_cr, kind in pairs:
            if fg_k in parsed and bg_k in parsed:
                bg_rgb = parsed[bg_k][0]
                fg_rgb = composite(parsed[fg_k][0], parsed[fg_k][1], bg_rgb)
                cr = contrast_ratio(fg_rgb, bg_rgb)
                if cr < min_cr:
                    fails.append(f"  FAIL [{kind}] {fg_k} on {bg_k}: {cr:.2f}:1 (need {min_cr:.1f}:1)")
                # Also check 50%-diluted focus ring when checking --ring
                if fg_k == "--ring":
                    cr50 = contrast_ratio(composite(parsed[fg_k][0], 0.5, bg_rgb), bg_rgb)
                    if cr50 < min_cr:
                        fails.append(f"  FAIL [focus-ring/50] {fg_k}/50 on {bg_k}: {cr50:.2f}:1 (need {min_cr:.1f}:1)")
        print(f"Theme {theme_name}: {len(fails)} contrast failures, {len(oog_list)} out-of-sRGB-gamut tokens")
        for f in fails:
            print(f)
        if oog_list:
            print(f"  Out-of-sRGB-gamut: {', '.join(oog_list)}")


def scan(root: str, css_override: str | None = None) -> None:
    results: dict[str, list[tuple[str, int]]] = {k: [] for k in CHECKS}
    total_files = 0
    tsx_files = 0
    top_dirs: dict[str, int] = {}

    for dp, _, fns in os.walk(root):
        for fn in sorted(fns):
            if not fn.endswith((".tsx", ".ts", ".css")):
                continue
            if fn.endswith((".test.tsx", ".test.ts")):
                continue
            total_files += 1
            path = os.path.join(dp, fn)
            rel = os.path.relpath(path, root)
            if fn.endswith(".tsx"):
                tsx_files += 1
                parts = rel.split(os.sep)
                bucket = "/".join(parts[:2]) if len(parts) >= 2 else parts[0]
                top_dirs[bucket] = top_dirs.get(bucket, 0) + 1
            try:
                lines = open(path, encoding="utf-8", errors="ignore").readlines()
            except OSError:
                continue
            for idx, line in enumerate(lines, 1):
                for key, (pat, _) in CHECKS.items():
                    if key == "raw-file-input" and rel.startswith("components/ui/"):
                        continue
                    if re.search(pat, line):
                        results[key].append((rel, idx))

    if tsx_files <= 10:
        tier = "SMALL (<=10 TSX) -> 2-3 parallel audit sub-agents"
    elif tsx_files <= 50:
        tier = "MEDIUM (11-50 TSX) -> 4 parallel audit sub-agents (1 per skill suite)"
    else:
        tier = "LARGE (>50 TSX) -> 6 parallel audit sub-agents (shard Vercel & Jakub)"

    print(f"Scanned {total_files} non-test TS/TSX/CSS files ({tsx_files} TSX) under {root}")
    print(f"Recommended fan-out: {tier}")
    top_summary = ", ".join(f"{k}({v})" for k, v in sorted(top_dirs.items(), key=lambda kv: -kv[1])[:8])
    print(f"Top TSX surfaces: {top_summary}\n")

    for key, (_, desc) in CHECKS.items():
        hits = results[key]
        sample = ", ".join(f"{f}:{n}" for f, n in hits[:6])
        more = f" (+{len(hits) - 6} more)" if len(hits) > 6 else ""
        print(f"[{len(hits):3d}] {key:18s} — {desc}")
        if sample:
            print(f"      {sample}{more}")

    css_path = css_override or os.path.join(root, "app", "globals.css")
    if os.path.isfile(css_path):
        audit_tokens(css_path)


if __name__ == "__main__":
    target = sys.argv[1] if len(sys.argv) > 1 else "src"
    css_arg = sys.argv[2] if len(sys.argv) > 2 else None
    if not os.path.isdir(target):
        print(f"Directory not found: {target}", file=sys.stderr)
        sys.exit(1)
    scan(target, css_arg)
