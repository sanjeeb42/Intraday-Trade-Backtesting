const state = {
  mode: "cached",
  signals: [],
  dailySummary: [],
  summary: null,
  sortKey: "TRADE_DATE",
  sortAsc: false,
  dailyChart: null,
  outcomeChart: null,
};

const els = {
  form: document.getElementById("simForm"),
  modeToggle: document.getElementById("modeToggle"),
  cachedGroup: document.getElementById("cachedGroup"),
  fetchGroup: document.getElementById("fetchGroup"),
  csvSelect: document.getElementById("csvSelect"),
  daysInput: document.getElementById("daysInput"),
  targetMetricSelect: document.getElementById("targetMetricSelect"),
  topNInput: document.getElementById("topNInput"),
  openDropInput: document.getElementById("openDropInput"),
  closeDropInput: document.getElementById("closeDropInput"),
  severeDropInput: document.getElementById("severeDropInput"),
  runBtn: document.getElementById("runBtn"),
  runSpinner: document.getElementById("runSpinner"),
  errorBanner: document.getElementById("errorBanner"),
  datasetBadge: document.getElementById("datasetBadge"),
  symbolSearch: document.getElementById("symbolSearch"),
  outcomeFilter: document.getElementById("outcomeFilter"),
  exportCsvBtn: document.getElementById("exportCsvBtn"),
  tradesBody: document.getElementById("tradesBody"),
  dailyBody: document.getElementById("dailyBody"),
  tradesTab: document.getElementById("tradesTab"),
  dailyTab: document.getElementById("dailyTab"),
  tradesActions: document.getElementById("tradesActions"),
};

async function init() {
  bindEvents();
  await loadDatasets();
  if (els.csvSelect.options.length > 0) {
    await runSimulation();
  }
}

function bindEvents() {
  els.modeToggle.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.modeToggle.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.mode = btn.dataset.mode;
      els.cachedGroup.classList.toggle("hidden", state.mode !== "cached");
      els.fetchGroup.classList.toggle("hidden", state.mode !== "fetch");
    });
  });

  els.form.addEventListener("submit", async (e) => {
    e.preventDefault();
    await runSimulation();
  });

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const showTrades = btn.dataset.tab === "trades";
      els.tradesTab.classList.toggle("hidden", !showTrades);
      els.dailyTab.classList.toggle("hidden", showTrades);
      els.tradesActions.classList.toggle("hidden", !showTrades);
    });
  });

  els.symbolSearch.addEventListener("input", renderTradesTable);
  els.outcomeFilter.addEventListener("change", renderTradesTable);
  els.exportCsvBtn.addEventListener("click", exportFilteredCsv);

  document.querySelectorAll("#tradesTab th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const key = th.dataset.sort;
      if (state.sortKey === key) {
        state.sortAsc = !state.sortAsc;
      } else {
        state.sortKey = key;
        state.sortAsc = false;
      }
      renderTradesTable();
    });
  });
}

async function loadDatasets(preferFile = null) {
  const res = await fetch("/api/datasets");
  const data = await res.json();
  els.csvSelect.innerHTML = "";

  for (const ds of data.datasets || []) {
    const opt = document.createElement("option");
    opt.value = ds.filename;
    opt.textContent = `${ds.filename} (${ds.size_kb} KB)`;
    els.csvSelect.appendChild(opt);
  }

  if (preferFile) {
    els.csvSelect.value = preferFile;
  } else if ([...els.csvSelect.options].some((o) => o.value === "nse_daily_last_200d.csv")) {
    els.csvSelect.value = "nse_daily_last_200d.csv";
  }
}

async function runSimulation() {
  setLoading(true);
  hideError();

  const payload = {
    mode: state.mode,
    csv_file: els.csvSelect.value,
    days: Number(els.daysInput.value),
    target_price_type: els.targetMetricSelect.value,
    top_n: Number(els.topNInput.value),
    min_open_drop: Number(els.openDropInput.value),
    min_close_drop: Number(els.closeDropInput.value),
    severe_close_drop: Number(els.severeDropInput.value),
  };

  try {
    const res = await fetch("/api/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Simulation failed.");
    }

    state.summary = data.summary;
    state.dailySummary = data.daily_summary || [];
    state.signals = data.signals || [];

    els.datasetBadge.textContent = `Dataset: ${data.dataset}`;
    if (state.mode === "fetch") {
      await loadDatasets(data.dataset);
    }

    renderKPIs();
    renderCharts();
    renderTradesTable();
    renderDailyTable();
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

function renderKPIs() {
  const s = state.summary;
  const metricLabel = s.target_price_type === "low" ? "Intraday Low" : "Closed";

  document.getElementById("kpiPairs").textContent = s.total_day_pairs;
  document.getElementById("kpiDaysSub").textContent = `${s.total_trading_days} trading days`;

  document.getElementById("kpiSetups").textContent = s.total_red_open_trades;
  document.getElementById("kpiAvgOpenSub").textContent = `Avg open: ${fmtPct(s.avg_open_pct)}`;

  document.getElementById("kpiTargetLabel").textContent = `${metricLabel} <= -${s.min_close_drop_pct}%`;
  document.getElementById("kpiTargetHits").textContent = s.total_closed_down_target;
  document.getElementById("kpiTargetRate").textContent = `Hit rate: ${s.hit_rate_target_pct.toFixed(2)}%`;

  document.getElementById("kpiSevereLabel").textContent = `${metricLabel} <= -${s.severe_close_drop_pct}%`;
  document.getElementById("kpiSevereHits").textContent = s.total_closed_down_severe;
  document.getElementById("kpiSevereRate").textContent = `Hit rate: ${s.hit_rate_severe_pct.toFixed(2)}%`;

  const avgMetricVal = s.target_price_type === "low" ? s.avg_low_pct : s.avg_close_pct;
  document.getElementById("kpiAvgTargetLabel").textContent =
    s.target_price_type === "low" ? "Avg Next-Day Low" : "Avg Next-Day Close";
  const avgCloseEl = document.getElementById("kpiAvgClose");
  avgCloseEl.textContent = fmtPct(avgMetricVal);
  avgCloseEl.className = `kpi-value ${avgMetricVal < 0 ? "neg" : "pos"}`;
  document.getElementById("kpiAvgCloseSub").textContent =
    s.target_price_type === "low"
      ? `Avg close: ${fmtPct(s.avg_close_pct)}`
      : `Avg low: ${fmtPct(s.avg_low_pct)}`;
}

function renderCharts() {
  if (typeof Chart === "undefined") return;

  const s = state.summary;
  const targetKey = `CLOSED_DOWN_${stripTrailingZero(s.min_close_drop_pct)}PCT`;
  const labels = state.dailySummary.map((d) => d.TRADE_DATE);
  const setups = state.dailySummary.map((d) => d.RED_OPEN_1PCT);
  const hits = state.dailySummary.map((d) => d[targetKey] ?? 0);

  if (state.dailyChart) state.dailyChart.destroy();
  state.dailyChart = new Chart(document.getElementById("dailyChart"), {
    type: "bar",
    data: {
      labels,
      datasets: [
        {
          label: "Red-Open Setups",
          data: setups,
          backgroundColor: "rgba(59, 130, 246, 0.55)",
          borderRadius: 4,
        },
        {
          label: `${s.target_price_type === "low" ? "Intraday Low" : "Closed"} <= -${s.min_close_drop_pct}%`,
          data: hits,
          backgroundColor: "rgba(16, 185, 129, 0.85)",
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { labels: { color: "#8b9bb4" } } },
      scales: {
        x: { ticks: { color: "#8b9bb4", maxTicksLimit: 10 }, grid: { display: false } },
        y: { ticks: { color: "#8b9bb4", precision: 0 }, grid: { color: "#263147" } },
      },
    },
  });

  const severe = s.total_closed_down_severe;
  const targetOnly = Math.max(0, s.total_closed_down_target - severe);
  const missed = Math.max(0, s.total_red_open_trades - s.total_closed_down_target);

  if (state.outcomeChart) state.outcomeChart.destroy();
  state.outcomeChart = new Chart(document.getElementById("outcomeChart"), {
    type: "doughnut",
    data: {
      labels: [
        `<= -${s.severe_close_drop_pct}%`,
        `-${s.min_close_drop_pct}% to -${s.severe_close_drop_pct}%`,
        `Missed Target`,
      ],
      datasets: [
        {
          data: [severe, targetOnly, missed],
          backgroundColor: ["#10b981", "#f59e0b", "#334155"],
          borderWidth: 0,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: "bottom", labels: { color: "#8b9bb4" } } },
    },
  });
}

function getFilteredSignals() {
  const query = els.symbolSearch.value.trim().toUpperCase();
  const filter = els.outcomeFilter.value;

  const filtered = state.signals.filter((row) => {
    if (query && !row.SYMBOL.includes(query)) return false;
    if (filter === "target" && !row.HIT_MIN_CLOSE_DROP) return false;
    if (filter === "severe" && !row.HIT_SEVERE_CLOSE_DROP) return false;
    if (filter === "missed" && row.HIT_MIN_CLOSE_DROP) return false;
    return true;
  });

  return filtered.sort((a, b) => {
    const va = a[state.sortKey];
    const vb = b[state.sortKey];
    if (typeof va === "number" && typeof vb === "number") {
      return state.sortAsc ? va - vb : vb - va;
    }
    return state.sortAsc
      ? String(va).localeCompare(String(vb))
      : String(vb).localeCompare(String(va));
  });
}

function renderTradesTable() {
  const rows = getFilteredSignals();
  els.tradesBody.innerHTML = rows
    .map((r) => {
      const badge = r.HIT_SEVERE_CLOSE_DROP
        ? `<span class="badge badge-severe">Hit &le; -${state.summary.severe_close_drop_pct}%</span>`
        : r.HIT_MIN_CLOSE_DROP
        ? `<span class="badge badge-target">Hit &le; -${state.summary.min_close_drop_pct}%</span>`
        : `<span class="badge badge-miss">Missed</span>`;

      return `
        <tr>
          <td>${r.PREV_DATE}</td>
          <td>${r.TRADE_DATE}</td>
          <td><strong>${r.SYMBOL}</strong></td>
          <td class="num pos">${fmtPct(r.PREV_GAIN_PCT)}</td>
          <td class="num">${r.PREV_CLOSE.toFixed(2)}</td>
          <td class="num">${r.NEXT_OPEN.toFixed(2)}</td>
          <td class="num">${r.NEXT_LOW.toFixed(2)}</td>
          <td class="num">${r.NEXT_CLOSE.toFixed(2)}</td>
          <td class="num neg">${fmtPct(r.NEXT_OPEN_PCT)}</td>
          <td class="num ${r.NEXT_LOW_PCT < 0 ? "neg" : "pos"}">${fmtPct(r.NEXT_LOW_PCT)}</td>
          <td class="num ${r.NEXT_CLOSE_PCT < 0 ? "neg" : "pos"}">${fmtPct(r.NEXT_CLOSE_PCT)}</td>
          <td>${badge}</td>
        </tr>
      `;
    })
    .join("");
}

function renderDailyTable() {
  const s = state.summary;
  const targetKey = `CLOSED_DOWN_${stripTrailingZero(s.min_close_drop_pct)}PCT`;
  const severeKey = `CLOSED_DOWN_${stripTrailingZero(s.severe_close_drop_pct)}PCT`;

  const metricLabel = s.target_price_type === "low" ? "Low" : "Closed";
  document.getElementById("dailyTargetCol").textContent = `${metricLabel} <= -${s.min_close_drop_pct}%`;
  document.getElementById("dailySevereCol").textContent = `${metricLabel} <= -${s.severe_close_drop_pct}%`;

  els.dailyBody.innerHTML = [...state.dailySummary]
    .reverse()
    .map(
      (d) => `
      <tr>
        <td>${d.PREV_DATE}</td>
        <td>${d.TRADE_DATE}</td>
        <td class="num">${d.TOP_GAINERS}</td>
        <td class="num">${d.RED_OPEN_1PCT}</td>
        <td class="num pos">${d[targetKey] ?? 0}</td>
        <td class="num">${d[severeKey] ?? 0}</td>
        <td class="num">${Number(d.HIT_RATE_PCT).toFixed(2)}%</td>
      </tr>
    `
    )
    .join("");
}

function exportFilteredCsv() {
  const rows = getFilteredSignals();
  if (!rows.length) return;
  const headers = Object.keys(rows[0]);
  const csv = [
    headers.join(","),
    ...rows.map((r) => headers.map((h) => JSON.stringify(r[h] ?? "")).join(",")),
  ].join("\n");

  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "backtest_simulation_signals.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function fmtPct(v) {
  const n = Number(v);
  return `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`;
}

function stripTrailingZero(num) {
  return String(Number(num));
}

function setLoading(loading) {
  els.runBtn.disabled = loading;
  els.runSpinner.classList.toggle("hidden", !loading);
}

function showError(msg) {
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove("hidden");
}

function hideError() {
  els.errorBanner.classList.add("hidden");
}

init();
