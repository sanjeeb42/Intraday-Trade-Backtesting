const state = {
  mode: "cached",
  currentDataset: null,
  signals: [],
  dailySummary: [],
  summary: null,
  sortKey: "TRADE_DATE",
  sortAsc: false,
  dailyChart: null,
  outcomeChart: null,
  modalTrade: null,
  modalCandles: [],
  liveCandles: [],
  liveInterval: "15m",
  chartMode: "ohlc",
  ohlcLwChart: null,
  liveLwChart: null,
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
  chartModal: document.getElementById("chartModal"),
  modalBackdrop: document.getElementById("modalBackdrop"),
  modalCloseBtn: document.getElementById("modalCloseBtn"),
  modalTitle: document.getElementById("modalTitle"),
  modalSub: document.getElementById("modalSub"),
  modalMetrics: document.getElementById("modalMetrics"),
  chartModeToggle: document.getElementById("chartModeToggle"),
  ohlcPane: document.getElementById("ohlcPane"),
  livePane: document.getElementById("livePane"),
  ohlcChartContainer: document.getElementById("ohlcChartContainer"),
  ohlcTooltip: document.getElementById("ohlcTooltip"),
  liveChartContainer: document.getElementById("liveChartContainer"),
  liveTooltip: document.getElementById("liveTooltip"),
  liveIntervalToggle: document.getElementById("liveIntervalToggle"),
  livePriceBadge: document.getElementById("livePriceBadge"),
  tvExternalLink: document.getElementById("tvExternalLink"),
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

  els.modalCloseBtn.addEventListener("click", closeChartModal);
  els.modalBackdrop.addEventListener("click", closeChartModal);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !els.chartModal.classList.contains("hidden")) {
      closeChartModal();
    }
  });

  els.chartModeToggle.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.chartModeToggle.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.chartMode = btn.dataset.chartMode;
      els.ohlcPane.classList.toggle("hidden", state.chartMode !== "ohlc");
      els.livePane.classList.toggle("hidden", state.chartMode !== "live");
      if (state.chartMode === "live" && state.modalTrade) {
        loadLiveChart(state.modalTrade.SYMBOL);
      } else if (state.chartMode === "ohlc") {
        requestAnimationFrame(() =>
          renderLightweightChart("ohlc", state.modalCandles, state.modalTrade, true)
        );
      }
    });
  });

  els.liveIntervalToggle.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      els.liveIntervalToggle.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.liveInterval = btn.dataset.interval;
      if (state.modalTrade) {
        loadLiveChart(state.modalTrade.SYMBOL);
      }
    });
  });
}

async function loadDatasets(preferFile = null) {
  const res = await fetch("api/datasets");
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
    const res = await fetch("api/simulate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Simulation failed.");
    }

    state.currentDataset = data.dataset;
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
    .map((r, idx) => {
      const badge = r.HIT_SEVERE_CLOSE_DROP
        ? `<span class="badge badge-severe">Hit &le; -${state.summary.severe_close_drop_pct}%</span>`
        : r.HIT_MIN_CLOSE_DROP
        ? `<span class="badge badge-target">Hit &le; -${state.summary.min_close_drop_pct}%</span>`
        : `<span class="badge badge-miss">Missed</span>`;

      return `
        <tr data-row-idx="${idx}" title="Click to view OHLC & Live chart for ${r.SYMBOL}">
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

  els.tradesBody.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", () => {
      const trade = rows[Number(tr.dataset.rowIdx)];
      if (trade) openChartModal(trade);
    });
  });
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

async function openChartModal(trade) {
  state.modalTrade = trade;
  els.modalTitle.textContent = `NSE: ${trade.SYMBOL}`;
  els.modalSub.textContent = `Top Gainer on ${trade.PREV_DATE} \u2192 Red Open on ${trade.TRADE_DATE}`;

  els.modalMetrics.innerHTML = `
    <div class="metric-chip"><span>Prev Gain</span><strong class="pos">${fmtPct(trade.PREV_GAIN_PCT)}</strong></div>
    <div class="metric-chip"><span>Prev Close</span><strong>${trade.PREV_CLOSE.toFixed(2)}</strong></div>
    <div class="metric-chip"><span>Open</span><strong class="neg">${trade.NEXT_OPEN.toFixed(2)} (${fmtPct(trade.NEXT_OPEN_PCT)})</strong></div>
    <div class="metric-chip"><span>Intraday Low</span><strong class="${trade.NEXT_LOW_PCT < 0 ? "neg" : "pos"}">${trade.NEXT_LOW.toFixed(2)} (${fmtPct(trade.NEXT_LOW_PCT)})</strong></div>
    <div class="metric-chip"><span>Close</span><strong class="${trade.NEXT_CLOSE_PCT < 0 ? "neg" : "pos"}">${trade.NEXT_CLOSE.toFixed(2)} (${fmtPct(trade.NEXT_CLOSE_PCT)})</strong></div>
  `;

  els.chartModal.classList.remove("hidden");
  els.ohlcTooltip.classList.add("hidden");
  els.liveTooltip.classList.add("hidden");
  els.tvExternalLink.href = `https://www.tradingview.com/chart/?symbol=NSE%3A${encodeURIComponent(trade.SYMBOL)}`;

  if (state.chartMode === "live") {
    loadLiveChart(trade.SYMBOL);
  }

  try {
    const qs = new URLSearchParams({
      symbol: trade.SYMBOL,
      csv_file: state.currentDataset || els.csvSelect.value,
      trade_date: trade.TRADE_DATE,
      before: "25",
      after: "5",
    });
    const res = await fetch(`api/stock-history?${qs.toString()}`);
    const data = await res.json();
    state.modalCandles = data.candles || [];
    if (state.chartMode === "ohlc") {
      requestAnimationFrame(() =>
        renderLightweightChart("ohlc", state.modalCandles, state.modalTrade, true)
      );
    }
  } catch (err) {
    console.error("Failed to load stock history:", err);
  }
}

function closeChartModal() {
  els.chartModal.classList.add("hidden");
  if (state.ohlcLwChart) {
    state.ohlcLwChart.remove();
    state.ohlcLwChart = null;
  }
  if (state.liveLwChart) {
    state.liveLwChart.remove();
    state.liveLwChart = null;
  }
}

async function loadLiveChart(symbol) {
  els.livePriceBadge.textContent = "Loading live data...";
  try {
    const qs = new URLSearchParams({
      symbol,
      interval: state.liveInterval,
    });
    const res = await fetch(`api/live-chart?${qs.toString()}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Live chart unavailable");
    state.liveCandles = data.candles || [];
    els.livePriceBadge.textContent = data.market_price
      ? `LTP: ₹${Number(data.market_price).toFixed(2)} (${state.liveInterval})`
      : `${state.liveInterval} (${state.liveCandles.length} bars)`;
    requestAnimationFrame(() =>
      renderLightweightChart("live", state.liveCandles, state.modalTrade, false)
    );
  } catch (err) {
    els.livePriceBadge.textContent = `Unavailable: ${err.message}`;
    state.liveCandles = [];
  }
}

function renderLightweightChart(kind, candles, trade, isBacktest) {
  if (typeof LightweightCharts === "undefined") return;
  const container = kind === "ohlc" ? els.ohlcChartContainer : els.liveChartContainer;
  const tooltipEl = kind === "ohlc" ? els.ohlcTooltip : els.liveTooltip;
  if (!container || !candles.length || !trade) return;

  if (kind === "ohlc" && state.ohlcLwChart) {
    state.ohlcLwChart.remove();
    state.ohlcLwChart = null;
  }
  if (kind === "live" && state.liveLwChart) {
    state.liveLwChart.remove();
    state.liveLwChart = null;
  }

  const rect = container.getBoundingClientRect();
  const isIntraday = !isBacktest && state.liveInterval !== "1d";

  const chart = LightweightCharts.createChart(container, {
    width: rect.width || 900,
    height: rect.height || 400,
    layout: {
      background: { color: "#0d131f" },
      textColor: "#8b9bb4",
    },
    grid: {
      vertLines: { color: "rgba(38, 49, 71, 0.55)" },
      horzLines: { color: "rgba(38, 49, 71, 0.55)" },
    },
    crosshair: {
      mode: LightweightCharts.CrosshairMode.Normal,
    },
    rightPriceScale: {
      borderColor: "#263147",
    },
    timeScale: {
      borderColor: "#263147",
      timeVisible: isIntraday,
      secondsVisible: false,
    },
  });

  if (kind === "ohlc") state.ohlcLwChart = chart;
  else state.liveLwChart = chart;

  const candleSeries = chart.addCandlestickSeries({
    upColor: "#10b981",
    downColor: "#ef4444",
    borderUpColor: "#10b981",
    borderDownColor: "#ef4444",
    wickUpColor: "#10b981",
    wickDownColor: "#ef4444",
  });

  const volumeSeries = chart.addHistogramSeries({
    priceFormat: { type: "volume" },
    priceScaleId: "",
  });
  volumeSeries.priceScale().applyOptions({
    scaleMargins: { top: 0.82, bottom: 0 },
  });

  const seenTimes = new Set();
  const candleData = [];
  const volumeData = [];
  const byTime = new Map();

  for (const c of candles) {
    const t = isIntraday ? c.TIME : c.DATE;
    if (seenTimes.has(t)) continue;
    seenTimes.add(t);

    const isUp = c.CLOSE_PRICE >= c.OPEN_PRICE;
    candleData.push({
      time: t,
      open: c.OPEN_PRICE,
      high: c.HIGH_PRICE,
      low: c.LOW_PRICE,
      close: c.CLOSE_PRICE,
    });
    volumeData.push({
      time: t,
      value: c.TTL_TRD_QNTY || 0,
      color: isUp ? "rgba(16, 185, 129, 0.35)" : "rgba(239, 68, 68, 0.35)",
    });
    byTime.set(t, c);
  }

  candleSeries.setData(candleData);
  volumeSeries.setData(volumeData);

  if (isBacktest) {
    const target1 = trade.PREV_CLOSE * (1 - state.summary.min_close_drop_pct / 100);
    const target2 = trade.PREV_CLOSE * (1 - state.summary.severe_close_drop_pct / 100);

    candleSeries.createPriceLine({
      price: trade.PREV_CLOSE,
      color: "#94a3b8",
      lineWidth: 1,
      lineStyle: LightweightCharts.LineStyle.Dashed,
      axisLabelVisible: true,
      title: "Prev Close",
    });
    candleSeries.createPriceLine({
      price: target1,
      color: "#f59e0b",
      lineWidth: 1,
      lineStyle: LightweightCharts.LineStyle.Dashed,
      axisLabelVisible: true,
      title: `-${state.summary.min_close_drop_pct}%`,
    });
    candleSeries.createPriceLine({
      price: target2,
      color: "#ef4444",
      lineWidth: 1,
      lineStyle: LightweightCharts.LineStyle.Dashed,
      axisLabelVisible: true,
      title: `-${state.summary.severe_close_drop_pct}%`,
    });

    const markers = [];
    if (byTime.has(trade.PREV_DATE)) {
      markers.push({
        time: trade.PREV_DATE,
        position: "aboveBar",
        color: "#10b981",
        shape: "arrowUp",
        text: "Top Gainer",
      });
    }
    if (byTime.has(trade.TRADE_DATE)) {
      markers.push({
        time: trade.TRADE_DATE,
        position: "aboveBar",
        color: "#ef4444",
        shape: "arrowDown",
        text: "Red Open",
      });
    }
    if (markers.length) {
      candleSeries.setMarkers(markers);
    }
  }

  chart.timeScale().fitContent();

  chart.subscribeCrosshairMove((param) => {
    if (!param || !param.time) {
      tooltipEl.classList.add("hidden");
      return;
    }
    const raw = byTime.get(param.time);
    if (!raw) {
      tooltipEl.classList.add("hidden");
      return;
    }
    tooltipEl.classList.remove("hidden");
    tooltipEl.innerHTML = `
      <strong>${raw.DATE}</strong> &nbsp;
      O: ${raw.OPEN_PRICE.toFixed(2)} &nbsp;
      H: ${raw.HIGH_PRICE.toFixed(2)} &nbsp;
      L: ${raw.LOW_PRICE.toFixed(2)} &nbsp;
      C: ${raw.CLOSE_PRICE.toFixed(2)} &nbsp;
      Vol: ${Number(raw.TTL_TRD_QNTY || 0).toLocaleString()}
    `;
  });
}

init();
