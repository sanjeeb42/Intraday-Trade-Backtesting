"""Main OOP runner: fetches X days of NSE data and runs the backtesting strategy."""

import argparse
from pathlib import Path
from typing import Optional

from backtester import BacktestConfig, BacktestResult, TopGainerReversalBacktester
from fetch_data import DATA_DIR, NSEDataFetcher, get_days_input


class BacktestRunner:
    """Orchestrates data fetching followed by strategy backtesting."""

    def __init__(
        self,
        fetcher: Optional[NSEDataFetcher] = None,
        config: Optional[BacktestConfig] = None,
    ) -> None:
        self.fetcher = fetcher or NSEDataFetcher()
        self.config = config or BacktestConfig()
        self.backtester = TopGainerReversalBacktester(config=self.config)

    def run(
        self,
        days: int,
        series: str = "EQ",
        save_signals: bool = True,
    ) -> BacktestResult:
        """Step 1: Fetch `days` of NSE data. Step 2: Run strategy backtest and report."""
        df, _ = self.fetcher.fetch_and_save(days=days, series=series)
        result = self.backtester.run(df)
        result.print_report()

        if save_signals and not result.signals_df.empty:
            out_path = Path(self.fetcher.data_dir) / f"backtest_signals_last_{days}d.csv"
            result.signals_df.to_csv(out_path, index=False)
            print(f"\nSaved qualified trade signals to {out_path}")

        return result


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Fetch X days of NSE data and run the Top Gainers -> Red Open backtest."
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
        help="NSE series to fetch (default: EQ; use ALL for all series).",
    )
    parser.add_argument("--top-n", type=int, default=20, help="Top gainers per day (default: 20).")
    parser.add_argument(
        "--min-open-drop",
        type=float,
        default=1.0,
        help="Minimum next-day red open percentage (default: 1.0).",
    )
    parser.add_argument(
        "--min-close-drop",
        type=float,
        default=3.0,
        help="Target minimum next-day close drop percentage (default: 3.0).",
    )
    parser.add_argument(
        "--severe-close-drop",
        type=float,
        default=4.0,
        help="Secondary close drop percentage to track (default: 4.0).",
    )
    parser.add_argument(
        "--target-price-type",
        choices=["close", "low"],
        default="close",
        help="Evaluate target drop using next-day 'close' or intraday 'low' (default: close).",
    )
    parser.add_argument(
        "--no-save-signals",
        action="store_true",
        help="Do not save qualified trade signals to a CSV file.",
    )
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    days = get_days_input(args.days)

    config = BacktestConfig(
        top_n=args.top_n,
        min_open_drop_pct=args.min_open_drop,
        min_close_drop_pct=args.min_close_drop,
        severe_close_drop_pct=args.severe_close_drop,
        target_price_type=args.target_price_type,
    )
    runner = BacktestRunner(fetcher=NSEDataFetcher(data_dir=DATA_DIR), config=config)
    runner.run(days=days, series=args.series, save_signals=not args.no_save_signals)


if __name__ == "__main__":
    main()
