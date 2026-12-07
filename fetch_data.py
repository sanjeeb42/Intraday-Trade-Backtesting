"""Fetch daily NSE equity OHLCV data (Bhavcopy) for the last X days."""

import argparse
from datetime import datetime, timedelta
from io import StringIO
from pathlib import Path
import time
from typing import Optional

import pandas as pd
import requests


DATA_DIR = Path(__file__).parent / "data"


class NSEDataFetcher:
    """Fetches and normalizes daily NSE Bhavcopy equity data."""

    BASE_URL = "https://nsearchives.nseindia.com/products/content/sec_bhavdata_full_{date_str}.csv"
    PREFERRED_COLS = [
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
    NUMERIC_COLS = [
        "OPEN_PRICE",
        "HIGH_PRICE",
        "LOW_PRICE",
        "CLOSE_PRICE",
        "PREV_CLOSE",
        "TTL_TRD_QNTY",
        "TURNOVER_LACS",
    ]

    def __init__(self, data_dir: Path = DATA_DIR, request_delay: float = 0.3) -> None:
        self.data_dir = Path(data_dir)
        self.request_delay = request_delay
        self.session = requests.Session()
        self.session.headers.update(
            {
                "User-Agent": (
                    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
                ),
                "Accept": "text/csv,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "en-US,en;q=0.9",
                "Referer": "https://www.nseindia.com/",
            }
        )

    def fetch_range(self, days: int, series: str = "EQ") -> pd.DataFrame:
        """Fetch NSE Bhavcopy data for the last `days` calendar days."""
        if not 1 <= days <= 365:
            raise ValueError("Days must be between 1 and 365.")

        end_date = datetime.now().date()
        start_date = end_date - timedelta(days=days)
        total_days = (end_date - start_date).days + 1

        print(f"Fetching NSE Bhavcopy from {start_date} to {end_date} ({total_days} calendar days)...")

        frames: list[pd.DataFrame] = []
        current = start_date
        while current <= end_date:
            if current.weekday() < 5:
                df_day = self._fetch_single_day(current)
                if df_day is not None:
                    frames.append(df_day)
                time.sleep(self.request_delay)
            current += timedelta(days=1)

        if not frames:
            raise RuntimeError("No data was fetched for the requested date range.")

        return self._clean_dataframe(pd.concat(frames, ignore_index=True), series=series)

    def _fetch_single_day(self, day) -> Optional[pd.DataFrame]:
        date_str = day.strftime("%d%m%Y")
        display_date = day.strftime("%d-%m-%Y")
        url = self.BASE_URL.format(date_str=date_str)
        try:
            resp = self.session.get(url, timeout=15)
            if resp.status_code == 200 and resp.text.strip():
                df = pd.read_csv(StringIO(resp.text))
                df["DATE"] = day.strftime("%Y-%m-%d")
                print(f"  [OK] {display_date}: {len(df)} rows")
                return df
            print(f"  [SKIP] {display_date}: no data (HTTP {resp.status_code})")
        except Exception as exc:
            print(f"  [SKIP] {display_date}: {exc}")
        return None

    def _clean_dataframe(self, combined: pd.DataFrame, series: str = "EQ") -> pd.DataFrame:
        combined.columns = [c.strip().upper() for c in combined.columns]

        for str_col in ("SYMBOL", "SERIES"):
            if str_col in combined.columns:
                combined[str_col] = combined[str_col].astype(str).str.strip().str.upper()

        if series.upper() != "ALL" and "SERIES" in combined.columns:
            combined = combined[combined["SERIES"] == series.upper()]

        existing_cols = [c for c in self.PREFERRED_COLS if c in combined.columns]
        if existing_cols:
            combined = combined[existing_cols].copy()

        for num_col in self.NUMERIC_COLS:
            if num_col in combined.columns:
                combined[num_col] = pd.to_numeric(combined[num_col], errors="coerce")

        return combined.sort_values(["DATE", "SYMBOL"]).reset_index(drop=True)

    def fetch_and_save(self, days: int, series: str = "EQ") -> tuple[pd.DataFrame, Path]:
        """Fetch data for `days` calendar days and save it as a CSV in `data_dir`."""
        df = self.fetch_range(days=days, series=series)
        self.data_dir.mkdir(parents=True, exist_ok=True)
        out_path = self.data_dir / f"nse_daily_last_{days}d.csv"
        df.to_csv(out_path, index=False)

        unique_symbols = df["SYMBOL"].nunique() if "SYMBOL" in df.columns else 0
        unique_dates = df["DATE"].nunique() if "DATE" in df.columns else 0
        print(
            f"\nSaved {len(df):,} rows ({unique_symbols} stocks across {unique_dates} trading days) "
            f"to {out_path}"
        )
        return df, out_path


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
    return NSEDataFetcher().fetch_range(days=days, series=series)


def main() -> None:
    args = parse_args()
    days = get_days_input(args.days)
    NSEDataFetcher().fetch_and_save(days=days, series=args.series)


if __name__ == "__main__":
    main()
