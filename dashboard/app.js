const state = {
  data: null,
  range: 14,
};

const formatNumber = (value) => new Intl.NumberFormat().format(value);

function formatDuration(milliseconds) {
  const seconds = Math.round(milliseconds / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

function formatDate(timestamp) {
  const date = new Date(timestamp);
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function renderChart(runs) {
  const svg = document.getElementById("trend-chart");
  const empty = document.getElementById("chart-empty");
  if (!runs.length) {
    svg.replaceChildren();
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  const width = 720;
  const height = 280;
  const padding = { top: 18, right: 16, bottom: 32, left: 38 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const values = [...runs].reverse();
  const points = values.map((run, index) => ({
    x:
      padding.left +
      (values.length === 1
        ? plotWidth / 2
        : (index / (values.length - 1)) * plotWidth),
    y: padding.top + ((100 - run.passRate) / 100) * plotHeight,
    run,
  }));
  const path = points
    .map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`)
    .join(" ");
  const area = `${path} L ${points.at(-1).x} ${padding.top + plotHeight} L ${points[0].x} ${padding.top + plotHeight} Z`;
  const grid = [0, 50, 75, 100]
    .map((value) => {
      const y = padding.top + ((100 - value) / 100) * plotHeight;
      return `<line class="chart-gridline" x1="${padding.left}" x2="${width - padding.right}" y1="${y}" y2="${y}" />
        <text class="chart-label" x="${padding.left - 10}" y="${y + 4}" text-anchor="end">${value}%</text>`;
    })
    .join("");
  const labels = points
    .filter(
      (_, index) =>
        values.length <= 7 ||
        index % Math.ceil(values.length / 6) === 0 ||
        index === values.length - 1,
    )
    .map(
      (point) =>
        `<text class="chart-label" x="${point.x}" y="${height - 7}" text-anchor="middle">#${point.run.number}</text>`,
    )
    .join("");

  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.innerHTML = `
    <defs>
      <linearGradient id="area-gradient" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" stop-color="#70b79f" stop-opacity="0.27" />
        <stop offset="100%" stop-color="#70b79f" stop-opacity="0.01" />
      </linearGradient>
    </defs>
    ${grid}
    <path class="chart-area" d="${area}" />
    <path class="chart-line" d="${path}" />
    ${points
      .map(
        (
          point,
          index,
        ) => `<circle class="chart-point ${index === points.length - 1 ? "latest" : ""}" cx="${point.x}" cy="${point.y}" r="${index === points.length - 1 ? 6 : 4}">
      <title>Run #${point.run.number}: ${point.run.passRate}% passed</title>
    </circle>`,
      )
      .join("")}
    ${labels}
  `;
}

function renderVolumeChart(runs) {
  const svg = document.getElementById("volume-chart");
  const empty = document.getElementById("volume-chart-empty");
  const values = [...runs].reverse().filter((run) => run.suiteCounts);
  if (!values.length) {
    svg.replaceChildren();
    empty.hidden = false;
    return;
  }

  empty.hidden = true;
  const width = 720;
  const height = 210;
  const padding = { top: 18, right: 16, bottom: 32, left: 38 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maximum = Math.max(
    10,
    Math.ceil(
      Math.max(...values.flatMap((run) => [
        run.suiteCounts.total,
        run.suiteCounts.ui,
        run.suiteCounts.api,
      ])) / 10,
    ) * 10,
  );
  const series = [
    { key: "total", label: "Total" },
    { key: "ui", label: "UI" },
    { key: "api", label: "API" },
  ];
  const xForIndex = (index) =>
    padding.left +
    (values.length === 1
      ? plotWidth / 2
      : (index / (values.length - 1)) * plotWidth);
  const yForValue = (value) =>
    padding.top + ((maximum - value) / maximum) * plotHeight;
  const gridValues = [0, maximum / 2, maximum];
  const grid = gridValues
    .map((value) => {
      const y = yForValue(value);
      return `<line class="chart-gridline" x1="${padding.left}" x2="${width - padding.right}" y1="${y}" y2="${y}" />
        <text class="chart-label" x="${padding.left - 10}" y="${y + 4}" text-anchor="end">${value}</text>`;
    })
    .join("");
  const lines = series
    .map(({ key, label }) => {
      const points = values.map((run, index) => ({
        x: xForIndex(index),
        y: yForValue(run.suiteCounts[key]),
        count: run.suiteCounts[key],
        run,
      }));
      const path = points
        .map((point, index) => `${index ? "L" : "M"} ${point.x} ${point.y}`)
        .join(" ");
      return `<path class="volume-line ${key}" d="${path}" />
        ${points
          .map(
            (point) => `<circle class="volume-point ${key}" cx="${point.x}" cy="${point.y}" r="3.5">
              <title>Run #${point.run.number}: ${point.count} ${label} tests</title>
            </circle>`,
          )
          .join("")}`;
    })
    .join("");
  const labels = values
    .map((run, index) => ({ run, index }))
    .filter(
      ({ index }) =>
        values.length <= 7 ||
        index % Math.ceil(values.length / 6) === 0 ||
        index === values.length - 1,
    )
    .map(
      ({ run, index }) =>
        `<text class="chart-label" x="${xForIndex(index)}" y="${height - 7}" text-anchor="middle">#${run.number}</text>`,
    )
    .join("");

  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.innerHTML = `${grid}${lines}${labels}`;
}

function renderRuns(runs) {
  const body = document.getElementById("runs-body");
  body.innerHTML = runs
    .slice(0, 8)
    .map((run) => {
      const status = run.counts.failed ? "Failed" : "Passed";
      const suiteCounts = run.suiteCounts || {
        total: run.total,
        ui: null,
        api: null,
      };
      const passed = run.counts.passed + run.counts.flaky;
      const runLink = run.url
        ? `<a href="${run.url}" target="_blank" rel="noopener">#${run.number} ↗</a>`
        : `#${run.number}`;
      return `
      <tr>
        <td>${runLink}</td>
        <td><span class="result-status ${run.counts.failed ? "failed" : ""}">${status}</span></td>
        <td><strong>${formatNumber(suiteCounts.total)}</strong></td>
        <td>${suiteCounts.ui === null ? "—" : formatNumber(suiteCounts.ui)}</td>
        <td>${suiteCounts.api === null ? "—" : formatNumber(suiteCounts.api)}</td>
        <td>${formatNumber(passed)} <span style="color:#a0aaa6">(${run.passRate}%)</span></td>
        <td>${formatNumber(run.counts.failed)}</td>
        <td>${formatNumber(run.counts.skipped)}</td>
        <td>${formatDuration(run.durationMs)}</td>
        <td>${formatDate(run.timestamp)}</td>
      </tr>`;
    })
    .join("");
}

function render() {
  const runs = state.data.runs.slice(0, state.range);
  const latest = runs[0];
  if (!latest) return;

  const previous = runs[1];
  const passDelta = previous
    ? Number((latest.passRate - previous.passRate).toFixed(1))
    : 0;
  const durationDelta = previous ? latest.durationMs - previous.durationMs : 0;
  const counts = latest.counts;
  const total = latest.total || 1;
  const passedPercent = (counts.passed / total) * 100;
  const failedPercent = (counts.failed / total) * 100;
  const flakyPercent = (counts.flaky / total) * 100;

  setText("pass-rate", `${latest.passRate.toFixed(1)}%`);
  setText("total-tests", formatNumber(latest.total));
  setText("duration", formatDuration(latest.durationMs));
  setText("failed-tests", formatNumber(counts.failed));
  setText(
    "test-breakdown",
    `${counts.passed} passed · ${counts.flaky} flaky · ${counts.skipped} skipped`,
  );
  setText(
    "failed-detail",
    counts.failed
      ? "Review the latest workflow run"
      : "No failures in the latest run",
  );
  setText(
    "pass-trend",
    previous
      ? `${passDelta >= 0 ? "↑" : "↓"} ${Math.abs(passDelta).toFixed(1)} pts · flaky counted as passed`
      : "Latest workflow run",
  );
  document
    .getElementById("pass-trend")
    .classList.toggle("positive", passDelta >= 0);
  document
    .getElementById("pass-trend")
    .classList.toggle("negative", passDelta < 0);
  setText(
    "duration-trend",
    previous
      ? `${durationDelta <= 0 ? "↓" : "↑"} ${formatDuration(Math.abs(durationDelta))} vs previous run`
      : "Execution time",
  );
  setText("run-label", `Run #${latest.number}`);
  setText("donut-total", formatNumber(latest.total));
  setText("passed-count", formatNumber(counts.passed));
  setText("failed-count", formatNumber(counts.failed));
  setText("flaky-count", formatNumber(counts.flaky));
  setText("skipped-count", formatNumber(counts.skipped));
  document.getElementById("donut").style.background = `conic-gradient(
    var(--green) 0 ${passedPercent}%,
    var(--red) ${passedPercent}% ${passedPercent + failedPercent}%,
    var(--amber) ${passedPercent + failedPercent}% ${passedPercent + failedPercent + flakyPercent}%,
    #dfe4e2 ${passedPercent + failedPercent + flakyPercent}% 100%
  )`;

  setText("updated-at", `Updated ${formatDate(state.data.generatedAt)}`);
  document.getElementById("repository-link").href =
    `https://github.com/${state.data.repository}`;
  setText(
    "status-copy",
    state.data.demo ? "Sample preview data" : "Live from GitHub Actions",
  );
  renderChart(runs);
  renderVolumeChart(runs);
  renderRuns(runs);
}

async function init() {
  document.querySelectorAll(".range-button").forEach((button) => {
    button.addEventListener("click", () => {
      state.range = Number(button.dataset.range);
      document
        .querySelectorAll(".range-button")
        .forEach((item) => item.classList.remove("active"));
      button.classList.add("active");
      render();
    });
  });

  try {
    const response = await fetch("./data/history.json", { cache: "no-store" });
    if (!response.ok)
      throw new Error(`Data request failed with ${response.status}`);
    state.data = await response.json();
    render();
    setText(
      "data-note",
      state.data.demo
        ? "Sample preview · real history starts with the first Pages deployment"
        : `${state.data.runs.length} workflow runs · last 30 retained`,
    );
  } catch (error) {
    setText("data-note", `Unable to load test history: ${error.message}`);
    setText("pass-trend", "Unable to load workflow data");
  }
}

init();
