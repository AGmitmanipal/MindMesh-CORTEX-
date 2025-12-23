from __future__ import annotations

import argparse
import asyncio
import json
import sys

from .web_search_agent import AgentOptions, search_web


def _parse_args(argv: list[str]) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="mindmesh_agent", description="Deterministic web search agent")
    p.add_argument("task", nargs="+", help="Task description, e.g. 'book movie tickets for Inception'")
    p.add_argument("--headful", action="store_true", help="Run with visible browser window")
    p.add_argument("--timeout-ms", type=int, default=30_000, help="Navigation timeout (ms)")
    p.add_argument("--wait-until", choices=["load", "domcontentloaded", "networkidle"], default="load")
    return p.parse_args(argv)


async def _run(argv: list[str]) -> int:
    args = _parse_args(argv)
    task = " ".join(args.task).strip()
    opts = AgentOptions(
        headless=not args.headful,
        navigation_timeout_ms=args.timeout_ms,
        wait_until=args.wait_until,
    )
    result = await search_web(task, options=opts)
    print(json.dumps(result, indent=2, ensure_ascii=False))
    return 0 if result.get("ok") else 1


def main() -> None:
    raise SystemExit(asyncio.run(_run(sys.argv[1:])))


if __name__ == "__main__":
    main()


