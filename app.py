"""OOP Web Server for the NSE Top Gainers -> Red Open Backtesting UI."""

import argparse
import json
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from backtester import BacktestConfig, TopGainerReversalBacktester
from fetch_data import DATA_DIR, NSEDataFetcher


STATIC_DIR = Path(__file__).parent / "static"

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
}


class BacktestAPIHandler(BaseHTTPRequestHandler):
    """Handles static UI assets and backtest simulation API endpoints."""

    data_dir: Path = DATA_DIR
    static_dir: Path = STATIC_DIR

    def log_message(self, format: str, *args: Any) -> None:
        """Keep server logs concise."""
        print(f"[HTTP] {self.address_string()} - {format % args}")

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/datasets":
            self._handle_list_datasets()
            return
        self._serve_static(parsed.path)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/simulate":
            self._handle_simulate()
            return
        self._send_json({"error": "Not found"}, status=HTTPStatus.NOT_FOUND)

    def _handle_list_datasets(self) -> None:
        self.data_dir.mkdir(parents=True, exist_ok=True)
        files = sorted(
            self.data_dir.glob("nse_daily_last_*d.csv"),
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        datasets = [
            {
                "filename": f.name,
                "size_kb": round(f.stat().st_size / 1024.0, 1),
            }
            for f in files
        ]
        self._send_json({"datasets": datasets})

    def _handle_simulate(self) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(length) if length > 0 else b"{}"
            payload = json.loads(raw_body.decode("utf-8"))

            mode = str(payload.get("mode", "cached")).lower()
            top_n = int(payload.get("top_n", 20))
            min_open_drop = float(payload.get("min_open_drop", 1.0))
            min_close_drop = float(payload.get("min_close_drop", 3.0))
            severe_close_drop = float(payload.get("severe_close_drop", 4.0))
            target_price_type = str(payload.get("target_price_type", "close")).lower()
            series = str(payload.get("series", "EQ")).upper()

            config = BacktestConfig(
                top_n=top_n,
                min_open_drop_pct=min_open_drop,
                min_close_drop_pct=min_close_drop,
                severe_close_drop_pct=severe_close_drop,
                target_price_type=target_price_type,
            )
            backtester = TopGainerReversalBacktester(config=config)

            if mode == "fetch":
                days = int(payload.get("days", 30))
                fetcher = NSEDataFetcher(data_dir=self.data_dir)
                df, saved_path = fetcher.fetch_and_save(days=days, series=series)
                dataset_name = saved_path.name
            else:
                csv_file = str(payload.get("csv_file", "")).strip()
                if not csv_file:
                    raise ValueError("Please select a cached dataset or switch to Fetch Fresh Data.")
                target_path = (self.data_dir / Path(csv_file).name).resolve()
                if not target_path.exists() or target_path.parent != self.data_dir.resolve():
                    raise FileNotFoundError(f"Dataset not found: {csv_file}")
                df = backtester.load_csv(target_path)
                dataset_name = target_path.name

            result = backtester.run(df)
            signals_df = result.signals_df

            avg_open_pct = round(float(signals_df["NEXT_OPEN_PCT"].mean()), 2) if not signals_df.empty else 0.0
            avg_low_pct = round(float(signals_df["NEXT_LOW_PCT"].mean()), 2) if not signals_df.empty else 0.0
            avg_close_pct = round(float(signals_df["NEXT_CLOSE_PCT"].mean()), 2) if not signals_df.empty else 0.0

            response = {
                "dataset": dataset_name,
                "summary": {
                    "total_trading_days": result.total_trading_days,
                    "total_day_pairs": result.total_day_pairs,
                    "top_n": config.top_n,
                    "min_open_drop_pct": config.min_open_drop_pct,
                    "min_close_drop_pct": config.min_close_drop_pct,
                    "severe_close_drop_pct": config.severe_close_drop_pct,
                    "target_price_type": config.target_price_type,
                    "total_red_open_trades": result.total_red_open_trades,
                    "total_closed_down_target": result.total_closed_down_target,
                    "total_closed_down_severe": result.total_closed_down_severe,
                    "hit_rate_target_pct": round(result.hit_rate_target_pct, 2),
                    "hit_rate_severe_pct": round(result.hit_rate_severe_pct, 2),
                    "avg_open_pct": avg_open_pct,
                    "avg_low_pct": avg_low_pct,
                    "avg_close_pct": avg_close_pct,
                },
                "daily_summary": result.daily_summary_df.to_dict(orient="records"),
                "signals": signals_df.to_dict(orient="records") if not signals_df.empty else [],
            }
            self._send_json(response)
        except Exception as exc:
            self._send_json({"error": str(exc)}, status=HTTPStatus.BAD_REQUEST)

    def _serve_static(self, req_path: str) -> None:
        rel_path = "index.html" if req_path in ("", "/") else req_path.lstrip("/")
        file_path = (self.static_dir / rel_path).resolve()

        if not str(file_path).startswith(str(self.static_dir.resolve())) or not file_path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return

        content_type = CONTENT_TYPES.get(file_path.suffix.lower(), "application/octet-stream")
        data = file_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _send_json(self, payload: dict[str, Any], status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


class BacktestWebServer:
    """Runs the local HTTP server for the backtesting UI."""

    def __init__(self, host: str = "127.0.0.1", port: int = 8050) -> None:
        self.host = host
        self.port = port

    def serve(self) -> None:
        server = ThreadingHTTPServer((self.host, self.port), BacktestAPIHandler)
        print(f"Backtest UI running at http://{self.host}:{self.port}")
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down server...")
        finally:
            server.server_close()


def main() -> None:
    parser = argparse.ArgumentParser(description="Start the NSE Backtesting Web UI.")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8050, help="Port to listen on (default: 8050)")
    args = parser.parse_args()
    BacktestWebServer(host=args.host, port=args.port).serve()


if __name__ == "__main__":
    main()
