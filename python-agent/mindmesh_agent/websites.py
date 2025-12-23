from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class WebsiteConfig:
    name: str
    url: str
    search_path: str
    search_param: str


def _cfg(name: str, url: str, search_path: str, search_param: str) -> WebsiteConfig:
    return WebsiteConfig(name=name, url=url, search_path=search_path, search_param=search_param)


# Common sites users may explicitly mention (by name or domain) in a task.
# If detected, we route directly to that site even if no category keywords are present.
SITE_ALIASES: list[tuple[str, WebsiteConfig]] = [
    # Search engines
    ("google", _cfg("Google", "https://www.google.com", "/search", "q")),
    ("google.com", _cfg("Google", "https://www.google.com", "/search", "q")),
    ("duckduckgo", _cfg("DuckDuckGo", "https://duckduckgo.com", "/", "q")),
    ("duckduckgo.com", _cfg("DuckDuckGo", "https://duckduckgo.com", "/", "q")),
    ("bing", _cfg("Bing", "https://www.bing.com", "/search", "q")),
    ("bing.com", _cfg("Bing", "https://www.bing.com", "/search", "q")),
    ("brave", _cfg("Brave Search", "https://search.brave.com", "/search", "q")),
    ("search.brave.com", _cfg("Brave Search", "https://search.brave.com", "/search", "q")),

    # Video / streaming
    ("youtube", _cfg("YouTube", "https://www.youtube.com", "/results", "search_query")),
    ("youtube.com", _cfg("YouTube", "https://www.youtube.com", "/results", "search_query")),
    ("netflix", _cfg("Netflix", "https://www.netflix.com", "/search", "q")),

    # Knowledge / docs
    ("wikipedia", _cfg("Wikipedia", "https://en.wikipedia.org", "/w/index.php", "search")),
    ("wikipedia.org", _cfg("Wikipedia", "https://en.wikipedia.org", "/w/index.php", "search")),
    ("github", _cfg("GitHub", "https://github.com", "/search", "q")),
    ("github.com", _cfg("GitHub", "https://github.com", "/search", "q")),
    ("stackoverflow", _cfg("Stack Overflow", "https://stackoverflow.com", "/search", "q")),
    ("stack overflow", _cfg("Stack Overflow", "https://stackoverflow.com", "/search", "q")),
    ("stackexchange", _cfg("Stack Exchange", "https://stackexchange.com", "/search", "q")),
    ("npm", _cfg("npm", "https://www.npmjs.com", "/search", "q")),
    ("pypi", _cfg("PyPI", "https://pypi.org", "/search", "q")),
    ("mdn", _cfg("MDN", "https://developer.mozilla.org", "/search", "q")),

    # Social / community
    ("reddit", _cfg("Reddit", "https://www.reddit.com", "/search", "q")),
    ("reddit.com", _cfg("Reddit", "https://www.reddit.com", "/search", "q")),
    ("x.com", _cfg("X", "https://x.com", "/search", "q")),
    ("twitter", _cfg("X", "https://x.com", "/search", "q")),
    ("linkedin", _cfg("LinkedIn", "https://www.linkedin.com", "/search/results/all", "keywords")),

    # Shopping
    ("amazon", _cfg("Amazon", "https://www.amazon.com", "/s", "k")),
    ("amazon.com", _cfg("Amazon", "https://www.amazon.com", "/s", "k")),
    ("ebay", _cfg("eBay", "https://www.ebay.com", "/sch/i.html", "_nkw")),
    ("ebay.com", _cfg("eBay", "https://www.ebay.com", "/sch/i.html", "_nkw")),
    ("etsy", _cfg("Etsy", "https://www.etsy.com", "/search", "q")),
    ("flipkart", _cfg("Flipkart", "https://www.flipkart.com", "/search", "q")),

    # Travel / maps
    ("maps", _cfg("Google Maps", "https://www.google.com", "/maps/search/", "api")),  # URL fallback will still work best
    ("google maps", _cfg("Google Maps", "https://www.google.com", "/maps/search/", "api")),
]


# Keep this as an ordered list for deterministic matching (first match wins).
WEBSITE_RULES: list[tuple[str, WebsiteConfig]] = [
    # Explicit “search on <site>” style keywords (high intent)
    ("on youtube", _cfg("YouTube", "https://www.youtube.com", "/results", "search_query")),
    ("on wikipedia", _cfg("Wikipedia", "https://en.wikipedia.org", "/w/index.php", "search")),
    ("on github", _cfg("GitHub", "https://github.com", "/search", "q")),
    ("on reddit", _cfg("Reddit", "https://www.reddit.com", "/search", "q")),
    ("on amazon", _cfg("Amazon", "https://www.amazon.com", "/s", "k")),
    ("on ebay", _cfg("eBay", "https://www.ebay.com", "/sch/i.html", "_nkw")),
    ("on booking", _cfg("Booking.com", "https://www.booking.com", "/searchresults.html", "ss")),
    ("on linkedin", _cfg("LinkedIn", "https://www.linkedin.com", "/search/results/all", "keywords")),

    # Core verticals (expanded)
    (
        "movie",
        _cfg("BookMyShow", "https://www.bookmyshow.com", "/search/", "q"),
    ),
    ("tickets", _cfg("BookMyShow", "https://www.bookmyshow.com", "/search/", "q")),
    ("cinema", _cfg("BookMyShow", "https://www.bookmyshow.com", "/search/", "q")),
    (
        "flight",
        _cfg("Google Flights", "https://www.google.com/travel/flights", "/search", "q"),
    ),
    ("flights", _cfg("Google Flights", "https://www.google.com/travel/flights", "/search", "q")),
    (
        "hotel",
        _cfg("Booking.com", "https://www.booking.com", "/searchresults.html", "ss"),
    ),
    ("booking", _cfg("Booking.com", "https://www.booking.com", "/searchresults.html", "ss")),
    ("airbnb", _cfg("Airbnb", "https://www.airbnb.com", "/s", "query")),
    ("stay", _cfg("Booking.com", "https://www.booking.com", "/searchresults.html", "ss")),
    (
        "restaurant",
        _cfg("Zomato", "https://www.zomato.com", "/search", "q"),
    ),
    ("food", _cfg("Google", "https://www.google.com", "/search", "q")),
    ("near me", _cfg("Google", "https://www.google.com", "/search", "q")),
    (
        "book",
        _cfg("Goodreads", "https://www.goodreads.com", "/search", "q"),
    ),
    ("goodreads", _cfg("Goodreads", "https://www.goodreads.com", "/search", "q")),
    (
        "product",
        _cfg("Amazon", "https://www.amazon.com", "/s", "k"),
    ),
    ("buy", _cfg("Amazon", "https://www.amazon.com", "/s", "k")),
    ("price", _cfg("Amazon", "https://www.amazon.com", "/s", "k")),

    # Jobs / hiring
    ("job", _cfg("LinkedIn", "https://www.linkedin.com", "/search/results/all", "keywords")),
    ("jobs", _cfg("LinkedIn", "https://www.linkedin.com", "/search/results/all", "keywords")),
    ("indeed", _cfg("Indeed", "https://www.indeed.com", "/jobs", "q")),

    # Code / developer
    ("repo", _cfg("GitHub", "https://github.com", "/search", "q")),
    ("github", _cfg("GitHub", "https://github.com", "/search", "q")),
    ("stackoverflow", _cfg("Stack Overflow", "https://stackoverflow.com", "/search", "q")),
    ("docs", _cfg("Google", "https://www.google.com", "/search", "q")),
    ("documentation", _cfg("Google", "https://www.google.com", "/search", "q")),

    # Media / video
    ("video", _cfg("YouTube", "https://www.youtube.com", "/results", "search_query")),
    ("youtube", _cfg("YouTube", "https://www.youtube.com", "/results", "search_query")),
]


DEFAULT_WEBSITE = WebsiteConfig(
    name="Google",
    url="https://www.google.com",
    search_path="/search",
    search_param="q",
)


SEARCH_SELECTORS: list[str] = [
    "input[type='search']",
    "input[placeholder*='search' i]",
    "input[placeholder*='Search' i]",
    "input[name='q']",
    "input[name='search']",
    'input[aria-label*="search" i]',
    ".search-input",
    "#search",
]


