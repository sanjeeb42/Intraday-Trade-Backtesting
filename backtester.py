"""Standalone OOP backtesting module for Top Gainers -> Next-Day Red Open reversal strategy."""

import argparse
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Union

import pandas as pd


@dataclass(frozen=True)
class BacktestConfig:
    """Configuration parameters for the Top Gainer Red-Open strategy."""

    top_n: int = 20
    min_open_drop_pct: float = 1.0
    min_close_drop_pct: float = 3.0
    severe_close_drop_pct: float = 4.0
    target_price_type: str = "close"

    def __post_init__(self) -> None:
        if self.top_n < 1:
            raise ValueError("top_n must be at least 1.")
        if self.min_open_drop_pct < 0 or self.min_close_drop_pct < 0 or self.severe_close_drop_pct < 0:
            raise ValueError("Drop percentage thresholds must be non-negative.")
        if self.target_price_type not in ("close", "low"):
            raise ValueError("target_price_type must be 'close' or 'low'.")


@dataclass
class BacktestResult:
    """Holds backtest outputs, daily breakdown, and aggregate statistics."""

    config: BacktestConfig
    total_trading_days: int
    total_day_pairs: int
    signals_df: pd.DataFrame
    daily_summary_df: pd.DataFrame

    @property
    def total_red_open_trades(self) -> int:
        return len(self.signals_df)

    @property
    def total_closed_down_target(self) -> int:
        if self.signals_df.empty:
            return 0
        return int(self.signals_df["HIT_MIN_CLOSE_DROP"].sum())

    @property
    def total_closed_down_severe(self) -> int:
        if self.signals_df.empty:
            return 0
        return int(self.signals_df["HIT_SEVERE_CLOSE_DROP"].sum())

    @property
    def hit_rate_target_pct(self) -> float:
        if self.total_red_open_trades == 0:
            return 0.0
        return (self.total_closed_down_target / self.total_red_open_trades) * 100.0

    @property
    def hit_rate_severe_pct(self) -> float:
        if self.total_red_open_trades == 0:
            return 0.0
        return (self.total_closed_down_severe / self.total_red_open_trades) * 100.0

    def print_report(self) -> None:
        """Print a formatted summary and trade-level breakdown to stdout."""
        cfg = self.config
        metric_label = "Intraday Low" if cfg.target_price_type == "low" else "Closed"
        print("\n" + "=" * 72)
        print("BACKTEST REPORT: Top Gainers -> Next-Day Red Open Continuation")
        print("=" * 72)
        print(f"Trading days in dataset     : {self.total_trading_days}")
        print(f"Day pairs evaluated (T -> T+1): {self.total_day_pairs}")
        print(f"Top gainers per day         : {cfg.top_n}")
        print(f"Next-day red open threshold : <= -{cfg.min_open_drop_pct:.2f}%")
        print(f"Target evaluation metric    : {metric_label}")
        print(
            f"Target drop thresholds      : <= -{cfg.min_close_drop_pct:.2f}% "
            f"(and <= -{cfg.severe_close_drop_pct:.2f}%)"
        )
        print("-" * 72)
        print(f"Qualified red-open setups   : {self.total_red_open_trades}")
        print(
            f"{metric_label} <= -{cfg.min_close_drop_pct:.1f}% down       : "
            f"{self.total_closed_down_target} ({self.hit_rate_target_pct:.2f}%)"
        )
        print(
            f"{metric_label} <= -{cfg.severe_close_drop_pct:.1f}% down       : "
            f"{self.total_closed_down_severe} ({self.hit_rate_severe_pct:.2f}%)"
        )
        print("=" * 72)

        if not self.daily_summary_df.empty:
            print("\nDaily Breakdown:")
            print(self.daily_summary_df.to_string(index=False))

        if not self.signals_df.empty:
            print("\nQualified Trades (Top Gainers that opened >=1% in red next day):")
            display_df = self.signals_df.copy()
            for col in ("PREV_GAIN_PCT", "NEXT_OPEN_PCT", "NEXT_LOW_PCT", "NEXT_CLOSE_PCT"):
                if col in display_df.columns:
                    display_df[col] = display_df[col].map(lambda v: f"{v:+.2f}%")
            print(display_df.to_string(index=False))
        else:
            print("\nNo stocks matched the criteria in the given date range.")


class TopGainerReversalBacktester:
    """Backtests whether top daily gainers that gap down >=1% next day close >=3-4% down."""

    REQUIRED_COLUMNS = {"DATE", "SYMBOL", "OPEN_PRICE", "LOW_PRICE", "CLOSE_PRICE", "PREV_CLOSE"}

    def __init__(self, config: Optional[BacktestConfig] = None) -> None:
        self.config = config or BacktestConfig()

    @classmethod
    def load_csv(cls, csv_path: Union[Path, str]) -> pd.DataFrame:
        """Load and normalize an NSE Bhavcopy CSV file."""
        df = pd.read_csv(csv_path)
        return cls._prepare_dataframe(df)

    @classmethod
    def _prepare_dataframe(cls, df: pd.DataFrame) -> pd.DataFrame:
        cleaned = df.copy()
        cleaned.columns = [c.strip().upper() for c in cleaned.columns]

        missing = cls.REQUIRED_COLUMNS - set(cleaned.columns)
        if missing:
            raise ValueError(f"Missing required columns in dataset: {sorted(missing)}")

        cleaned["DATE"] = cleaned["DATE"].astype(str).str.strip()
        cleaned["SYMBOL"] = cleaned["SYMBOL"].astype(str).str.strip().str.upper()

        for col in ("OPEN_PRICE", "HIGH_PRICE", "LOW_PRICE", "CLOSE_PRICE", "PREV_CLOSE"):
            if col in cleaned.columns:
                cleaned[col] = pd.to_numeric(cleaned[col], errors="coerce")

        return cleaned.dropna(subset=["DATE", "SYMBOL", "OPEN_PRICE", "LOW_PRICE", "CLOSE_PRICE", "PREV_CLOSE"])

    def run(self, df: pd.DataFrame) -> BacktestResult:
        """Execute the backtest over all consecutive trading-day pairs in `df`."""
        data = self._prepare_dataframe(df)
        trading_dates = sorted(data["DATE"].unique())

        if len(trading_dates) < 2:
            raise ValueError(
                f"Need at least 2 trading days to run backtest, found {len(trading_dates)}."
            )

        by_date = {date: frame for date, frame in data.groupby("DATE", sort=False)}
        signals: list[dict] = []
        daily_rows: list[dict] = []

        for idx in range(len(trading_dates) - 1):
            prev_date = trading_dates[idx]
            next_date = trading_dates[idx + 1]

            top_gainers = self._get_top_gainers(by_date[prev_date])
            day_signals = self._evaluate_next_day(
                prev_date=prev_date,
                next_date=next_date,
                top_gainers=top_gainers,
                next_day_df=by_date[next_date],
            )
            signals.extend(day_signals)

            red_count = len(day_signals)
            target_hits = sum(1 for row in day_signals if row["HIT_MIN_CLOSE_DROP"])
            severe_hits = sum(1 for row in day_signals if row["HIT_SEVERE_CLOSE_DROP"])
            daily_rows.append(
                {
                    "PREV_DATE": prev_date,
                    "TRADE_DATE": next_date,
                    "TOP_GAINERS": len(top_gainers),
                    "RED_OPEN_1PCT": red_count,
                    f"CLOSED_DOWN_{self.config.min_close_drop_pct:g}PCT": target_hits,
                    f"CLOSED_DOWN_{self.config.severe_close_drop_pct:g}PCT": severe_hits,
                    "HIT_RATE_PCT": round((target_hits / red_count) * 100.0, 2) if red_count else 0.0,
                }
            )

        signals_df = pd.DataFrame(signals)
        daily_summary_df = pd.DataFrame(daily_rows)

        return BacktestResult(
            config=self.config,
            total_trading_days=len(trading_dates),
            total_day_pairs=len(trading_dates) - 1,
            signals_df=signals_df,
            daily_summary_df=daily_summary_df,
        )

    def _get_top_gainers(self, day_df: pd.DataFrame) -> pd.DataFrame:
        valid = day_df[day_df["PREV_CLOSE"] > 0].copy()
        valid["GAIN_PCT"] = ((valid["CLOSE_PRICE"] - valid["PREV_CLOSE"]) / valid["PREV_CLOSE"]) * 100.0
        return valid.sort_values("GAIN_PCT", ascending=False).head(self.config.top_n)

    def _evaluate_next_day(
        self,
        prev_date: str,
        next_date: str,
        top_gainers: pd.DataFrame,
        next_day_df: pd.DataFrame,
    ) -> list[dict]:
        merged = top_gainers[["SYMBOL", "CLOSE_PRICE", "GAIN_PCT"]].merge(
            next_day_df[["SYMBOL", "OPEN_PRICE", "LOW_PRICE", "CLOSE_PRICE", "PREV_CLOSE"]],
            on="SYMBOL",
            how="inner",
            suffixes=("_PREV", "_NEXT"),
        )
        if merged.empty:
            return []

        ref_prev_close = merged["PREV_CLOSE"].where(merged["PREV_CLOSE"] > 0, merged["CLOSE_PRICE_PREV"])
        merged = merged[ref_prev_close > 0].copy()
        ref_prev_close = merged["PREV_CLOSE"].where(merged["PREV_CLOSE"] > 0, merged["CLOSE_PRICE_PREV"])

        merged["NEXT_OPEN_PCT"] = ((merged["OPEN_PRICE"] - ref_prev_close) / ref_prev_close) * 100.0
        merged["NEXT_LOW_PCT"] = ((merged["LOW_PRICE"] - ref_prev_close) / ref_prev_close) * 100.0
        merged["NEXT_CLOSE_PCT"] = ((merged["CLOSE_PRICE_NEXT"] - ref_prev_close) / ref_prev_close) * 100.0

        red_opens = merged[merged["NEXT_OPEN_PCT"] <= -self.config.min_open_drop_pct]

        results: list[dict] = []
        for _, row in red_opens.iterrows():
            low_pct = float(row["NEXT_LOW_PCT"])
            close_pct = float(row["NEXT_CLOSE_PCT"])
            eval_pct = low_pct if self.config.target_price_type == "low" else close_pct
            results.append(
                {
                    "PREV_DATE": prev_date,
                    "TRADE_DATE": next_date,
                    "SYMBOL": row["SYMBOL"],
                    "PREV_GAIN_PCT": float(row["GAIN_PCT"]),
                    "PREV_CLOSE": float(row["CLOSE_PRICE_PREV"]),
                    "NEXT_OPEN": float(row["OPEN_PRICE"]),
                    "NEXT_LOW": float(row["LOW_PRICE"]),
                    "NEXT_CLOSE": float(row["CLOSE_PRICE_NEXT"]),
                    "NEXT_OPEN_PCT": float(row["NEXT_OPEN_PCT"]),
                    "NEXT_LOW_PCT": low_pct,
                    "NEXT_CLOSE_PCT": close_pct,
                    "HIT_MIN_CLOSE_DROP": eval_pct <= -self.config.min_close_drop_pct,
                    "HIT_SEVERE_CLOSE_DROP": eval_pct <= -self.config.severe_close_drop_pct,
                }
            )
        return results


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run Top Gainers -> Next-Day Red Open backtest on an NSE CSV file."
    )
    parser.add_argument("--csv", required=True, help="Path to NSE daily Bhavcopy CSV file.")
    parser.add_argument("--top-n", type=int, default=20, help="Number of top gainers per day (default: 20).")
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
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    config = BacktestConfig(
        top_n=args.top_n,
        min_open_drop_pct=args.min_open_drop,
        min_close_drop_pct=args.min_close_drop,
        severe_close_drop_pct=args.severe_close_drop,
        target_price_type=args.target_price_type,
    )
    backtester = TopGainerReversalBacktester(config=config)
    df = backtester.load_csv(args.csv)
    result = backtester.run(df)
    result.print_report()


if __name__ == "__main__":
    main()
