# Indian Stock Market Backtesting

Object-oriented Python project for fetching daily NSE equity Bhavcopy data and backtesting the **Top Gainers -> Next-Day Red Open** continuation strategy.

## Setup

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Web UI Simulator (`app.py`)

Launch the interactive dashboard to run simulations, inspect charts, filter trades, and export CSVs:

```bash
python app.py
```

Then open `http://127.0.0.1:8050` in your browser.

## Run Full Pipeline (`main.py`)

Fetches the last `X` days of NSE data using `NSEDataFetcher`, runs `TopGainerReversalBacktester`, prints the report, and saves qualified signals to `data/backtest_signals_last_<days>d.csv`:

```bash
python main.py --days 30
```

Or run interactively without `--days` to be prompted:

```bash
python main.py
```

Optional strategy flags:
- `--top-n 20` (default: 20 top gainers per day)
- `--min-open-drop 1.0` (default: at least 1% negative open next day)
- `--min-close-drop 3.0` (default: at least 3% down close)
- `--severe-close-drop 4.0` (default: also track at least 4% down close)

## Standalone Modules

- **Fetch Data Only (`fetch_data.py`)**:
  ```bash
  python fetch_data.py --days 30
  ```
- **Run Backtest Only (`backtester.py`)**:
  ```bash
  python backtester.py --csv data/nse_daily_last_5d.csv
  ```
