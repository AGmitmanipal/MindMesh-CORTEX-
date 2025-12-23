from __future__ import annotations

from dataclasses import asdict, dataclass
from typing import Any, Literal, TypedDict
from urllib.parse import quote_plus

from playwright.async_api import Browser, Page, async_playwright

from .query import extract_search_query
from .websites import DEFAULT_WEBSITE, SEARCH_SELECTORS, SITE_ALIASES, WEBSITE_RULES, WebsiteConfig


class SearchResult(TypedDict, total=False):
    ok: bool
    task: str
    website: str
    finalUrl: str
    title: str
    searchQuery: str
    message: str
    error: str


def detect_website(task: str) -> WebsiteConfig:
    task_lower = task.lower()

    # 1) If the user explicitly mentions a known site/domain, route directly there.
    for needle, cfg in SITE_ALIASES:
        if needle in task_lower:
            return cfg

    # 2) Otherwise use deterministic keyword rules (first match wins).
    for keyword, cfg in WEBSITE_RULES:
        if keyword in task_lower:
            return cfg
    return DEFAULT_WEBSITE


@dataclass
class AgentOptions:
    headless: bool = True
    navigation_timeout_ms: int = 30_000
    search_input_timeout_ms: int = 2_000
    wait_until: Literal["load", "domcontentloaded", "networkidle"] = "load"


async def _try_fill_search_input(page: Page, search_query: str, *, input_timeout_ms: int) -> bool:
    for selector in SEARCH_SELECTORS:
        try:
            loc = page.locator(selector).first
            await loc.wait_for(state="visible", timeout=input_timeout_ms)
            await loc.fill(search_query)
            await loc.press("Enter")
            return True
        except Exception:
            continue
    return False


def _build_fallback_search_url(website: WebsiteConfig, search_query: str) -> str:
    return f"{website.url}{website.search_path}?{website.search_param}={quote_plus(search_query)}"


async def search_web(task: str, *, options: AgentOptions | None = None) -> SearchResult:
    """
    Deterministic web search agent (Python port of server/services/web-search-agent.ts).
    """
    opts = options or AgentOptions()
    browser: Browser | None = None

    try:
        website = detect_website(task)
        search_query = extract_search_query(task)

        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=opts.headless)
            page = await browser.new_page()

            await page.goto(
                website.url,
                wait_until=opts.wait_until,
                timeout=opts.navigation_timeout_ms,
            )

            found = await _try_fill_search_input(
                page, search_query, input_timeout_ms=opts.search_input_timeout_ms
            )
            if found:
                await page.wait_for_load_state(opts.wait_until, timeout=opts.navigation_timeout_ms)
            else:
                search_url = _build_fallback_search_url(website, search_query)
                await page.goto(
                    search_url,
                    wait_until=opts.wait_until,
                    timeout=opts.navigation_timeout_ms,
                )

            final_url = page.url
            title = await page.title()
            await page.close()

            return {
                "ok": True,
                "task": task,
                "website": website.name,
                "finalUrl": final_url,
                "title": title,
                "searchQuery": search_query,
                "message": f'Successfully navigated to {website.name} search results for "{search_query}"',
            }
    except Exception as e:
        return {
            "ok": False,
            "task": task,
            "website": "Unknown",
            "finalUrl": "",
            "title": "",
            "searchQuery": "",
            "error": str(e),
        }
    finally:
        if browser is not None:
            try:
                await browser.close()
            except Exception:
                pass


