"""Fetch daily NSE equity OHLCV data (Bhavcopy) for the last X days."""

import argparse
from datetime import datetime, timedelta
from pathlib import Path
import time

from typing import Optional

import pandas as pd
import requests


DATA_DIR = Path(__file__).parent / "data"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch daily NSE equity Open/High/Low/Close/Volume for the last X days."
    )
    parser.add_argument(
        "--days",
        type=int,
        default=None,
        help="Number of calendar days back from today (1 to 365).",
    )
    parser.add_argument(
        "--series",
        type=str,
        default="EQ",
        help="NSE series to keep (default: EQ for regular equities; use ALL to keep all).",
    )
    return parser.parse_args()


def get_days_input(days_arg: Optional[int]) -> int:
    if days_arg is not None:
        days = days_arg
    else:
        raw = input("Enter number of days to fetch (1-365): ").strip()
        days = int(raw)

    if not 1 <= days <= 365:
        raise ValueError("Days must be between 1 and 365.")
    return days


def fetch_bhavcopy_range(days: int, series: str = "EQ") -> pd.DataFrame:
    end_date = datetime.now().date()
    start_date = end_date - timedelta(days=days)

    frames: list[pd.DataFrame] = []
    current = start_date
    total_days = (end_date - start_date).days + 1

    print(f"Fetching NSE Bhavcopy from {start_date} to {end_date} ({total_days} calendar days)...")

    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        ),
        "Accept": "text/csv,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Referer": "https://www.nseindia.com/",
    }
    session = requests.Session()
    session.headers.update(headers)

    while current <= end_date:
        # Skip weekends
        if current.weekday() < 5:
            date_str = current.strftime("%d%m%Y")
            display_date = current.strftime("%d-%m-%Y")
            url = f"https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_{date_str}.csv"
            try:
                resp = session.get(url, timeout=15)
                if resp.status_code == 200 and resp.text.strip():
                    from io import StringIO
                    df = pd.read_csv(StringIO(resp.text))
                    df["DATE"] = current.strftime("%Y-%m-%d")
                    frames.append(df)
                    print(f"  [OK] {display_date}: {len(df)} rows")
                else:
                    print(f"  [SKIP] {display_date}: no data (HTTP {resp.status_code})")
            except Exception as exc:
                print(f"  [SKIP] {display_date}: {exc}")
            time.sleep(0.3)
        current += timedelta(days=1)

    if not frames:
        raise RuntimeError("No data was fetched for the requested date range.")

    combined = pd.concat(frames, ignore_index=True)

    # Normalize column names
    combined.columns = [c.strip().upper() for c in combined.columns]

    if series.upper() != "ALL" and "SERIES" in combined.columns:
        combined = combined[combined["SERIES"].astype(str).str.strip().str.upper() == series.upper()]

    # Keep standard OHLCV columns if present
    preferred_cols = [
        "DATE",
        "SYMBOL",
        "SERIES",
        "OPEN_PRICE",
        "HIGH_PRICE",
        "LOW_PRICE",
        "CLOSE_PRICE",
        "PREV_CLOSE",
        "TTL_TRD_QNTY",
        "TURNOVER_LACS",
    ]
    existing_cols = [c for c in preferred_cols if c in combined.columns]
    if existing_cols:
        combined = combined[existing_cols]

    combined = combined.sort_values(["DATE", "SYMBOL"]).reset_index(drop=True)
    return combined


def main() -> None:
    args = parse_args()
    days = get_days_input(args.days)

    df = fetch_bhavcopy_range(days=days, series=args.series)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    out_path = DATA_DIR / f"nse_daily_last_{days}d.csv"
    df.to_csv(out_path, index=False)

    unique_symbols = df["SYMBOL"].nunique() if "SYMBOL" in df.columns else 0
    unique_dates = df["DATE"].nunique() if "DATE" in df.columns else 0
    print(f"\nSaved {len(df):,} rows ({unique_symbols} stocks across {unique_dates} trading days) to {out_path}")


if __name__ == "__main__":
    main()
