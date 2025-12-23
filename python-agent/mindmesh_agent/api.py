from __future__ import annotations

import argparse

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from .web_search_agent import search_web


app = FastAPI(title="MindMesh Python Agent", version="0.1.0")

# Allow local dev dashboards to call this API directly (optional if you proxy via Cortex server).
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8080",
        "http://localhost:8080",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_methods=["*"],
    allow_headers=["*"],
)


class AgentRunRequest(BaseModel):
    task: str = Field(min_length=1)


@app.post("/api/agent/run")
async def run_agent(req: AgentRunRequest):
    result = await search_web(req.task)
    if not result.get("ok"):
        # Match the TS route behavior (400 for invalid input happens earlier via validation).
        raise HTTPException(status_code=500, detail=result.get("error") or "Agent error")
    return result


def _parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="mindmesh_agent.api", description="Run the MindMesh Python agent API")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=3000)
    return p.parse_args()


def main() -> None:
    args = _parse_args()
    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()


