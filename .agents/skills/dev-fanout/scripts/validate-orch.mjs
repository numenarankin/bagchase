#!/usr/bin/env node
/**
 * Zero-dependency validator for .orch/ JSON manifests, rolling DAG dependencies,
 * disjoint territories, risk-tiered reviews, and inter-role handoffs.
 * Usage: node validate-orch.mjs [.orch]
 */
import fs from "node:fs";
import path from "node:path";

const orchDir = process.argv[2] || ".orch";

const ENUMS = {
  riskTier: new Set(["low", "standard", "critical"]),
  podStatus: new Set([
    "pending",
    "coding",
    "ready_for_tests",
    "testing",
    "ready_for_eval",
    "evaluating",
    "changes_requested",
    "approved_for_merge",
    "merging",
    "conflict_returned",
    "merged",
    "escalated",
  ]),
  queueStatus: new Set(["queued", "merging", "merged", "conflict_returned"]),
  coderStatus: new Set(["ready_for_tests", "blocked"]),
  specReviewStatus: new Set(["passed", "changes_requested"]),
  testStatus: new Set(["ready_for_eval", "changes_requested", "blocked"]),
  evalStatus: new Set(["approved_for_merge", "changes_requested", "escalated"]),
  evalRole: new Set(["general", "domain_math", "security_concurrency"]),
  targetRole: new Set([null, "coder", "test_writer"]),
  conflictType: new Set([
    "boundary_violation",
    "git_merge",
    "typecheck_failure",
    "semantic_test_failure",
    "schema_drift",
  ]),
};

const errors = [];
const fail = (file, msg) => errors.push(`${file}: ${msg}`);

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    fail(filePath, `Invalid JSON: ${err.message}`);
    return null;
  }
}

function assertString(file, obj, key, { allowNull = false } = {}) {
  const val = obj?.[key];
  if (allowNull && val === null) return;
  if (typeof val !== "string" || val.length === 0) {
    fail(file, `"${key}" must be a non-empty string${allowNull ? " or null" : ""}`);
  }
}

function assertEnum(file, obj, key, set) {
  if (!set.has(obj?.[key])) {
    fail(file, `"${key}" must be one of [${[...set].join(", ")}], got ${JSON.stringify(obj?.[key])}`);
  }
}

function assertArray(file, obj, key) {
  if (!Array.isArray(obj?.[key])) {
    fail(file, `"${key}" must be an array`);
    return false;
  }
  return true;
}

function pathsOverlap(a, b) {
  const na = a.replace(/^\.\//, "");
  const nb = b.replace(/^\.\//, "");
  const pa = na.endsWith("/") ? na : `${na}/`;
  const pb = nb.endsWith("/") ? nb : `${nb}/`;
  return na === nb || na.startsWith(pb) || nb.startsWith(pa);
}

function isDescendant(ancestorsMap, podA, podB) {
  return ancestorsMap.get(podA)?.has(podB) || ancestorsMap.get(podB)?.has(podA);
}

if (!fs.existsSync(orchDir)) {
  console.error(`ERROR: Directory not found: ${orchDir}`);
  process.exit(2);
}

// 1. Validate progress.json (supports flat DAG `pods[]` or legacy `waves[]`)
const progressPath = path.join(orchDir, "progress.json");
const podsById = new Map();

if (!fs.existsSync(progressPath)) {
  fail(progressPath, "Missing required progress.json");
} else {
  const progress = readJson(progressPath);
  if (progress) {
    if (progress.schema_version !== 1) fail(progressPath, '"schema_version" must be 1');
    assertString(progressPath, progress, "plan_path");
    assertString(progressPath, progress, "contract_spine_sha");
    assertArray(progressPath, progress, "central_wiring_files");
    if (progress.max_concurrent_pods !== undefined) {
      if (typeof progress.max_concurrent_pods !== "number" || progress.max_concurrent_pods < 1 || progress.max_concurrent_pods > 8) {
        fail(progressPath, '"max_concurrent_pods" must be a number between 1 and 8');
      }
    }

    const allPods = Array.isArray(progress.pods)
      ? progress.pods
      : Array.isArray(progress.waves)
        ? progress.waves.flatMap((w) => w.pods || [])
        : null;

    if (!allPods) {
      fail(progressPath, 'Must contain "pods" array');
    } else {
      for (const pod of allPods) {
        assertString(progressPath, pod, "pod_id");
        if (podsById.has(pod.pod_id)) fail(progressPath, `Duplicate pod_id "${pod.pod_id}"`);
        podsById.set(pod.pod_id, pod);
        assertEnum(progressPath, pod, "risk_tier", ENUMS.riskTier);
        assertArray(progressPath, pod, "depends_on");
        assertString(progressPath, pod, "branch");
        assertString(progressPath, pod, "worktree_path");
        assertEnum(progressPath, pod, "status", ENUMS.podStatus);
        if (typeof pod.fix_round !== "number" || pod.fix_round < 0) {
          fail(progressPath, `Pod "${pod.pod_id}" "fix_round" must be >= 0`);
        }
        assertArray(progressPath, pod, "allowed_code_paths");
        assertArray(progressPath, pod, "allowed_test_paths");
        assertString(progressPath, pod, "merged_sha", { allowNull: true });

        // Validate optional test_slices[] are disjoint subsets of allowed_test_paths[]
        if (pod.test_slices !== undefined) {
          if (!Array.isArray(pod.test_slices)) {
            fail(progressPath, `Pod "${pod.pod_id}" "test_slices" must be an array`);
          } else {
            const seenSlices = [];
            for (const sl of pod.test_slices) {
              assertString(progressPath, sl, "slice_id");
              if (assertArray(progressPath, sl, "allowed_test_paths")) {
                for (const sp of sl.allowed_test_paths) {
                  const withinParent = (pod.allowed_test_paths || []).some((p) => pathsOverlap(sp, p));
                  if (!withinParent) {
                    fail(progressPath, `Pod "${pod.pod_id}" slice "${sl.slice_id}" path "${sp}" outside allowed_test_paths`);
                  }
                  for (const prev of seenSlices) {
                    if (prev.slice_id !== sl.slice_id && pathsOverlap(sp, prev.path)) {
                      fail(progressPath, `Pod "${pod.pod_id}" slices "${prev.slice_id}" and "${sl.slice_id}" overlap on "${sp}"`);
                    }
                  }
                  seenSlices.push({ slice_id: sl.slice_id, path: sp });
                }
              }
            }
          }
        }
      }

      // Check DAG references, cycles, and non-overlapping paths for concurrently runnable pods
      const ancestors = new Map();
      const visiting = new Set();
      function getAncestors(id) {
        if (ancestors.has(id)) return ancestors.get(id);
        if (visiting.has(id)) {
          fail(progressPath, `Dependency cycle detected involving pod "${id}"`);
          return new Set();
        }
        visiting.add(id);
        const pod = podsById.get(id);
        const set = new Set();
        for (const dep of pod?.depends_on || []) {
          if (!podsById.has(dep)) {
            fail(progressPath, `Pod "${id}" depends on unknown pod "${dep}"`);
            continue;
          }
          set.add(dep);
          for (const a of getAncestors(dep)) set.add(a);
        }
        visiting.delete(id);
        ancestors.set(id, set);
        return set;
      }

      for (const id of podsById.keys()) getAncestors(id);

      const podList = [...podsById.values()];
      for (let i = 0; i < podList.length; i++) {
        for (let j = i + 1; j < podList.length; j++) {
          const a = podList[i];
          const b = podList[j];
          if (isDescendant(ancestors, a.pod_id, b.pod_id)) continue;
          const pathsA = [...(a.allowed_code_paths || []), ...(a.allowed_test_paths || [])];
          const pathsB = [...(b.allowed_code_paths || []), ...(b.allowed_test_paths || [])];
          for (const pa of pathsA) {
            for (const pb of pathsB) {
              if (pathsOverlap(pa, pb)) {
                fail(
                  progressPath,
                  `Concurrently runnable pods "${a.pod_id}" (${pa}) and "${b.pod_id}" (${pb}) have overlapping write paths`
                );
              }
            }
          }
        }
      }
    }
  }
}

// 2. Validate merge-queue.json
const queuePath = path.join(orchDir, "merge-queue.json");
if (fs.existsSync(queuePath)) {
  const mq = readJson(queuePath);
  if (mq) {
    if (mq.schema_version !== 1) fail(queuePath, '"schema_version" must be 1');
    assertString(queuePath, mq, "active_pod_id", { allowNull: true });
    if (assertArray(queuePath, mq, "queue")) {
      for (const item of mq.queue) {
        assertString(queuePath, item, "pod_id");
        assertString(queuePath, item, "branch");
        assertString(queuePath, item, "worktree_path");
        assertEnum(queuePath, item, "status", ENUMS.queueStatus);
      }
    }
  }
}

// 3. Validate pod handoffs
const podsDir = path.join(orchDir, "pods");
if (fs.existsSync(podsDir)) {
  for (const podId of fs.readdirSync(podsDir)) {
    const podDir = path.join(podsDir, podId);
    if (!fs.statSync(podDir).isDirectory()) continue;

    for (const file of fs.readdirSync(podDir)) {
      if (!file.endsWith(".json")) continue;
      const fullPath = path.join(podDir, file);
      const data = readJson(fullPath);
      if (!data) continue;
      if (data.schema_version !== 1) fail(fullPath, '"schema_version" must be 1');
      if (data.pod_id !== podId) fail(fullPath, `"pod_id" (${data.pod_id}) !== directory (${podId})`);

      if (file === "coder-handoff.json") {
        assertEnum(fullPath, data, "status", ENUMS.coderStatus);
        assertString(fullPath, data, "commit_sha");
        assertArray(fullPath, data, "files_changed");
        assertArray(fullPath, data, "checks_run");
      } else if (file === "spec-review.json") {
        assertEnum(fullPath, data, "status", ENUMS.specReviewStatus);
        assertString(fullPath, data, "reviewed_sha");
        assertArray(fullPath, data, "findings");
      } else if (file === "test-handoff.json" || file.startsWith("test-handoff-")) {
        assertEnum(fullPath, data, "status", ENUMS.testStatus);
        assertString(fullPath, data, "commit_sha");
        assertArray(fullPath, data, "test_files_changed");
        assertArray(fullPath, data, "checks_run");
        assertArray(fullPath, data, "defects_found");
        if (data.status === "changes_requested" && (!Array.isArray(data.defects_found) || data.defects_found.length === 0)) {
          fail(fullPath, '"defects_found" must be non-empty when status is "changes_requested"');
        }
      } else if (file === "eval-result.json" || file === "eval-domain.json" || file === "eval-security.json") {
        assertEnum(fullPath, data, "evaluator_role", ENUMS.evalRole);
        assertEnum(fullPath, data, "status", ENUMS.evalStatus);
        assertEnum(fullPath, data, "target_role", ENUMS.targetRole);
        assertString(fullPath, data, "evaluated_sha");
        if (typeof data.boundary_check_passed !== "boolean") fail(fullPath, '"boundary_check_passed" must be boolean');
        assertArray(fullPath, data, "checks_run");
        if (data.status === "approved_for_merge" && !data.boundary_check_passed) {
          fail(fullPath, 'Cannot set "approved_for_merge" when "boundary_check_passed" is false');
        }
        if (data.status === "changes_requested" && data.target_role === null) {
          fail(fullPath, '"target_role" must be "coder" or "test_writer" when status is "changes_requested"');
        }
      } else if (file === "conflict.json") {
        assertEnum(fullPath, data, "conflict_type", ENUMS.conflictType);
        assertEnum(fullPath, data, "target_role", new Set(["coder", "test_writer"]));
        assertString(fullPath, data, "error_summary");
        assertString(fullPath, data, "required_action");
      }
    }
  }
}

if (errors.length > 0) {
  console.error(`VALIDATION FAILED (${errors.length} error(s)):`);
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(`OK: All .orch/ manifests, DAG dependencies, and handoffs in "${orchDir}" are valid.`);
