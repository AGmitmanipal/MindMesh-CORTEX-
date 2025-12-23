# MindMesh Python Agent (Deterministic Web Search Agent)

This is a Python port of the deterministic agent described in `AGENT_README.md` and implemented in TypeScript at `server/services/web-search-agent.ts`.

It:
- Detects an appropriate website from the task (movies/flights/hotels/restaurants/books/products; else Google)
- Extracts a clean search query from the task
- Opens the site in a headless browser (Playwright)
- Finds a search input, submits the query, and returns the final URL + page title

## Setup (Windows)

From repo root:

```powershell
cd D:\MindMesh\python-agent
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m playwright install chromium
```

## Run (CLI)

```powershell
python -m mindmesh_agent "book movie tickets for Inception"
```

Headful (visible browser):

```powershell
python -m mindmesh_agent "find flights from New York to London" --headful
```

## Run (HTTP API)

Starts a small FastAPI server that matches the README’s endpoint shape:

```powershell
python -m mindmesh_agent.api --host 127.0.0.1 --port 3000
```

Then:

```powershell
curl -X POST http://127.0.0.1:3000/api/agent/run -H "Content-Type: application/json" -d "{\"task\":\"search for wireless headphones\"}"
```

The response shape matches the TS version: `{ ok, task, website, finalUrl, title, searchQuery, message|error }`.


