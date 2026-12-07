# Indian Stock Market Backtesting

Project for fetching daily NSE equity data (Open, High, Low, Close, Volume) and running strategy backtests.

## Setup

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## Fetch Data

Fetch the last `X` days of daily NSE Bhavcopy data (e.g. last 30 days):

```bash
python fetch_data.py --days 30
```

Or run without arguments to be prompted for the number of days:

```bash
python fetch_data.py
```

The output is saved to `data/nse_daily_last_<days>d.csv`.
