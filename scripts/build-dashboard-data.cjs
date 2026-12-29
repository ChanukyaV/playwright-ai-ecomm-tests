const fs = require("fs");
const path = require("path");

const inputPath = path.resolve(
  process.env.DASHBOARD_INPUT || "playwright-results.json",
);
const previousPath = path.resolve(
  process.env.DASHBOARD_HISTORY || "dashboard/data/previous-history.json",
);
const outputPath = path.resolve(
  process.env.DASHBOARD_OUTPUT || "dashboard/data/history.json",
);

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw new Error(`Unable to read ${filePath}: ${error.message}`);
  }
}

function visitTests(suite, tests = []) {
  for (const spec of suite.specs || []) {
    for (const test of spec.tests || []) {
      tests.push({ spec, test });
    }
  }

  for (const child of suite.suites || []) visitTests(child, tests);
  return tests;
}

// The JSON report puts the outcome on the test; results[].status is "passed", "failed", "timedOut", etc.
function classify(test) {
  if (test.status === "unexpected") return "failed";
  if (test.status === "flaky") return "flaky";
  if (test.status === "skipped") return "skipped";
  return "passed";
}

function classifySuite(spec) {
  const file = (spec.file || "").replaceAll("\\", "/").toLowerCase();
  if (/(^|\/)api(\/|$)/.test(file)) return "api";
  if (/(^|\/)ui(\/|$)/.test(file)) return "ui";
  return "other";
}

function buildSummary(report) {
  const tests = (report.suites || []).flatMap((suite) => visitTests(suite));
  const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0 };
  const suiteCounts = { total: 0, ui: 0, api: 0, other: 0 };
  const suiteOutcomes = {
    ui: { passed: 0, failed: 0, skipped: 0 },
    api: { passed: 0, failed: 0, skipped: 0 },
  };
  let durationMs = 0;

  for (const { spec, test } of tests) {
    const outcome = classify(test);
    const suite = classifySuite(spec);
    counts[outcome] += 1;
    suiteCounts.total += 1;
    suiteCounts[suite] += 1;
    if (suiteOutcomes[suite]) {
      suiteOutcomes[suite][
        outcome === "flaky" ? "passed" : outcome
      ] += 1;
    }
    durationMs += (test.results || []).reduce(
      (total, result) => total + (result.duration || 0),
      0,
    );
  }

  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  const executed = total - counts.skipped;
  const passed = counts.passed + counts.flaky;
  const calculatePassRate = ({ passed, failed }) => {
    const executed = passed + failed;
    return executed ? Number(((passed / executed) * 100).toFixed(1)) : null;
  };
  const passRate = executed
    ? Number(((passed / executed) * 100).toFixed(1))
    : 0;

  return {
    counts,
    suiteCounts,
    suitePassRates: {
      total: passRate,
      ui: calculatePassRate(suiteOutcomes.ui),
      api: calculatePassRate(suiteOutcomes.api),
    },
    total,
    passRate,
    durationMs: Math.round(durationMs),
  };
}

const report = readJson(inputPath);
if (!report)
  throw new Error(`Playwright JSON report not found at ${inputPath}`);

const previous = readJson(previousPath);
const checkedIn = outputPath === previousPath ? null : readJson(outputPath);
// Checked-in entries come first so corrections to a run override the published copy.
const existingRuns = [
  ...(checkedIn?.demo ? [] : checkedIn?.runs || []),
  ...(previous?.demo ? [] : previous?.runs || []),
].filter(
  (run, index, runs) => runs.findIndex((item) => item.id === run.id) === index,
);
const runId = process.env.GITHUB_RUN_ID || `local-${Date.now()}`;
const runNumber =
  Number(process.env.GITHUB_RUN_NUMBER) || existingRuns.length + 1;
const summary = buildSummary(report);
const repository =
  process.env.GITHUB_REPOSITORY || "ChanukyaV/playwright-ai-ecomm-tests";
const serverUrl = process.env.GITHUB_SERVER_URL || "https://github.com";

const run = {
  id: runId,
  number: runNumber,
  timestamp: process.env.DASHBOARD_TIMESTAMP || new Date().toISOString(),
  branch: process.env.GITHUB_REF_NAME || "local",
  commit: (process.env.GITHUB_SHA || "local").slice(0, 7),
  actor: process.env.GITHUB_ACTOR || "local",
  event: process.env.GITHUB_EVENT_NAME || "manual",
  url: process.env.GITHUB_RUN_ID
    ? `${serverUrl}/${repository}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : "",
  ...summary,
};

const runs = [run, ...existingRuns.filter((item) => item.id !== run.id)]
  .sort((a, b) => b.number - a.number)
  .slice(0, 30);
const payload = {
  generatedAt: new Date().toISOString(),
  repository,
  demo: false,
  runs,
};

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
console.log(
  `Dashboard updated with run #${run.number}: ${run.counts.passed}/${run.total} passed (${run.passRate}%).`,
);
