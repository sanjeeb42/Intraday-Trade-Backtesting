# NSE Top Gainers -> Red-Open Backtester

**Live Simulator:** http://130.210.41.114/backtest/

![Dashboard](assets/dashboard.jpg)

## Strategy

For each pair of consecutive NSE trading days `(T, T+1)`:

1. Rank `EQ` stocks on day `T` by daily gain `((CLOSE - PREV_CLOSE) / PREV_CLOSE) * 100` and take the top `20`.
2. On day `T+1`, filter stocks that open at least `1%` below previous close (`open_pct <= -1.0%`).
3. Measure how many hit `-3%` and `-4%` down on day `T+1`, evaluated against either **Intraday Low** (`LOW_PRICE`) or **Close** (`CLOSE_PRICE`).

## Project Layout

- `fetch_data.py` — `NSEDataFetcher` for downloading and cleaning NSE Bhavcopy CSVs.
- `backtester.py` — `TopGainerReversalBacktester` and `BacktestConfig` (can run standalone on any CSV).
- `main.py` — `BacktestRunner` that fetches `X` days of data and runs the backtest.
- `app.py` — HTTP server + JSON API (`/api/datasets`, `/api/simulate`, `/api/stock-history`, `/api/live-chart`).
- `static/` — Dashboard UI with interactive simulation controls, TradingView Lightweight Charts (backtest OHLC + live intraday), and CSV export.

## Setup

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Usage

**Web UI:**

```bash
python app.py --port 8050
```

**Fetch + Backtest CLI:**

```bash
python main.py --days 200 --top-n 20 --target-price-type low
```

**Standalone Modules:**

```bash
python fetch_data.py --days 30
python backtester.py --csv data/nse_daily_last_200d.csv --target-price-type low
```
