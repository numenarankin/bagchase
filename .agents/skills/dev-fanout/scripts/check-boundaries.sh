#!/usr/bin/env bash
# Deterministically checks that all files modified on the current branch relative to
# <base_ref> stay strictly within a pod's declared allowed_code_paths + allowed_test_paths
# in .orch/progress.json.
#
# Usage:
#   check-boundaries.sh <pod-id> [base_ref] [orch_dir] [mode: all|code|tests]

set -euo pipefail

POD_ID="${1:-}"
BASE_REF="${2:-main}"
ORCH_DIR="${3:-.orch}"
MODE="${4:-all}"

if [[ -z "$POD_ID" ]]; then
  echo "Usage: $0 <pod-id> [base_ref] [orch_dir] [all|code|tests]" >&2
  exit 2
fi

PROGRESS_FILE="${ORCH_DIR}/progress.json"
if [[ ! -f "$PROGRESS_FILE" ]]; then
  echo "ERROR: Missing progress file: $PROGRESS_FILE" >&2
  exit 2
fi

CHANGED_FILES="$(git diff --name-only "${BASE_REF}...HEAD")"
if [[ -z "$CHANGED_FILES" ]]; then
  echo "OK: No changed files relative to ${BASE_REF}."
  exit 0
fi

node -e '
const fs = require("fs");
const [progressPath, podId, mode, changedRaw] = process.argv.slice(1);
const progress = JSON.parse(fs.readFileSync(progressPath, "utf8"));
const allPods = Array.isArray(progress.pods)
  ? progress.pods
  : (progress.waves || []).flatMap(w => w.pods || []);
const pod = allPods.find(p => p.pod_id === podId) || null;
if (!pod) {
  console.error(`ERROR: Pod "${podId}" not found in ${progressPath}`);
  process.exit(2);
}

const allowed = [];
if (mode === "all" || mode === "code") allowed.push(...(pod.allowed_code_paths || []));
if (mode === "all" || mode === "tests") allowed.push(...(pod.allowed_test_paths || []));

if (allowed.length === 0) {
  console.error(`ERROR: Pod "${podId}" has no allowed paths for mode="${mode}"`);
  process.exit(2);
}

const files = changedRaw.split("\n").map(s => s.trim()).filter(Boolean);
const violations = [];

for (const file of files) {
  const ok = allowed.some(prefix => {
    const norm = prefix.replace(/^\.\//, "");
    return file === norm || file.startsWith(norm.endsWith("/") ? norm : norm + "/");
  });
  if (!ok) violations.push(file);
}

if (violations.length > 0) {
  console.error(`BOUNDARY VIOLATION for pod "${podId}" (mode=${mode}):`);
  console.error(`Allowed prefixes: ${JSON.stringify(allowed)}`);
  for (const v of violations) console.error(`  - ${v}`);
  process.exit(1);
}

console.log(`OK: All ${files.length} changed file(s) for pod "${podId}" (mode=${mode}) are within allowed boundaries.`);
' "$PROGRESS_FILE" "$POD_ID" "$MODE" "$CHANGED_FILES"
