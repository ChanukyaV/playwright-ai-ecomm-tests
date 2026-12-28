const fs = require("fs");
const path = require("path");

const historyPath = path.resolve("dashboard/data/history.json");
const summaryPath = process.env.GITHUB_STEP_SUMMARY;

if (!summaryPath) {
  console.log("GITHUB_STEP_SUMMARY is not available; skipping Actions summary.");
  process.exit(0);
}

const history = JSON.parse(fs.readFileSync(historyPath, "utf8"));
const runs = history.runs.slice(0, 8);

function formatDuration(milliseconds) {
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

function formatDate(timestamp) {
  return new Date(timestamp).toISOString().replace("T", " ").slice(0, 16);
}

function display(value) {
  return value === null || value === undefined ? "—" : value;
}

const lines = [
  "## Automation test results",
  "",
  "| Run | Status | Total | UI | API | Passed | Failed | Skipped | Duration | Completed (UTC) |",
  "|---|---|---:|---:|---:|---:|---:|---:|---:|---|",
];

for (const run of runs) {
  const passed = run.counts.passed + run.counts.flaky;
  const suiteCounts = run.suiteCounts || {
    total: run.total,
    ui: null,
    api: null,
  };
  const runLabel = run.url ? `[${run.number}](${run.url})` : `${run.number}`;
  const status = run.counts.failed ? "❌ Failed" : "✅ Passed";

  lines.push(
    `| ${runLabel} | ${status} | ${display(suiteCounts.total)} | ${display(suiteCounts.ui)} | ${display(suiteCounts.api)} | ${passed} | ${run.counts.failed} | ${run.counts.skipped} | ${formatDuration(run.durationMs)} | ${formatDate(run.timestamp)} |`,
  );
}

lines.push(
  "",
  "> Passed includes flaky tests that passed after a retry. Skipped tests are excluded from the pass-rate calculation.",
  "",
);

fs.appendFileSync(summaryPath, `${lines.join("\n")}\n`);
console.log(`Published ${runs.length} automation run summaries.`);
