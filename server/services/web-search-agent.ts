import { chromium } from "playwright";
import type { Browser, Page } from "playwright";

interface SearchResult {
  ok: boolean;
  task: string;
  website: string;
  finalUrl: string;
  title: string;
  searchQuery: string;
  message?: string;
  error?: string;
}

// Map task keywords to appropriate websites
const WEBSITE_MAP: Record<string, { name: string; url: string; searchPath: string; searchParam: string }> = {
  // Explicit sites (users often say “on X”)
  "youtube": { name: "YouTube", url: "https://www.youtube.com", searchPath: "/results", searchParam: "search_query" },
  "wikipedia": { name: "Wikipedia", url: "https://en.wikipedia.org", searchPath: "/w/index.php", searchParam: "search" },
  "github": { name: "GitHub", url: "https://github.com", searchPath: "/search", searchParam: "q" },
  "reddit": { name: "Reddit", url: "https://www.reddit.com", searchPath: "/search", searchParam: "q" },
  "ebay": { name: "eBay", url: "https://www.ebay.com", searchPath: "/sch/i.html", searchParam: "_nkw" },
  "linkedin": { name: "LinkedIn", url: "https://www.linkedin.com", searchPath: "/search/results/all", searchParam: "keywords" },

  "movie": {
    name: "BookMyShow",
    url: "https://www.bookmyshow.com",
    searchPath: "/search/",
    searchParam: "q",
  },
  "tickets": {
    name: "BookMyShow",
    url: "https://www.bookmyshow.com",
    searchPath: "/search/",
    searchParam: "q",
  },
  "flight": {
    name: "Google Flights",
    url: "https://www.google.com/travel/flights",
    searchPath: "/search",
    searchParam: "q",
  },
  "flights": {
    name: "Google Flights",
    url: "https://www.google.com/travel/flights",
    searchPath: "/search",
    searchParam: "q",
  },
  "hotel": {
    name: "Booking.com",
    url: "https://www.booking.com",
    searchPath: "/searchresults.html",
    searchParam: "ss",
  },
  "booking": {
    name: "Booking.com",
    url: "https://www.booking.com",
    searchPath: "/searchresults.html",
    searchParam: "ss",
  },
  "airbnb": {
    name: "Airbnb",
    url: "https://www.airbnb.com",
    searchPath: "/s",
    searchParam: "query",
  },
  "restaurant": {
    name: "Zomato",
    url: "https://www.zomato.com",
    searchPath: "/search",
    searchParam: "q",
  },
  "book": {
    name: "Goodreads",
    url: "https://www.goodreads.com",
    searchPath: "/search",
    searchParam: "q",
  },
  "goodreads": {
    name: "Goodreads",
    url: "https://www.goodreads.com",
    searchPath: "/search",
    searchParam: "q",
  },
  "product": {
    name: "Amazon",
    url: "https://www.amazon.com",
    searchPath: "/s",
    searchParam: "k",
  },
  "amazon": {
    name: "Amazon",
    url: "https://www.amazon.com",
    searchPath: "/s",
    searchParam: "k",
  },
  "jobs": {
    name: "LinkedIn",
    url: "https://www.linkedin.com",
    searchPath: "/search/results/all",
    searchParam: "keywords",
  },
  "job": {
    name: "LinkedIn",
    url: "https://www.linkedin.com",
    searchPath: "/search/results/all",
    searchParam: "keywords",
  },
  "indeed": {
    name: "Indeed",
    url: "https://www.indeed.com",
    searchPath: "/jobs",
    searchParam: "q",
  },
};

function detectWebsite(task: string): { name: string; url: string; searchPath: string; searchParam: string } {
  const taskLower = task.toLowerCase();

  // Check for keywords to determine the best website
  for (const [keyword, config] of Object.entries(WEBSITE_MAP)) {
    if (taskLower.includes(keyword)) {
      return config;
    }
  }

  // Default to Google Search
  return {
    name: "Google",
    url: "https://www.google.com",
    searchPath: "/search",
    searchParam: "q",
  };
}

function extractSearchQuery(task: string, keyword?: string): string {
  // Remove common keywords to extract the actual search query
  let query = task.toLowerCase();

  const stopwords = [
    "search for",
    "find",
    "book",
    "look for",
    "get me",
    "browse",
    "show me",
    "i want",
    "can you",
    "please",
    // Common “search on <site>” hints
    "on youtube",
    "on wikipedia",
    "on github",
    "on reddit",
    "on amazon",
    "on ebay",
    "on booking",
    "on linkedin",
    "on stackoverflow",
    "on stack overflow",
    "on duckduckgo",
    "on bing",
  ];

  stopwords.forEach((word) => {
    query = query.replace(new RegExp(`\\b${word}\\b`, "g"), "");
  });

  return query.trim().replace(/\s+/g, " ");
}

export async function searchWeb(task: string): Promise<SearchResult> {
  let browser: Browser | null = null;

  try {
    console.log(`[WebSearchAgent] Starting search for: ${task}`);

    // Determine which website to use
    const website = detectWebsite(task);
    const searchQuery = extractSearchQuery(task);

    console.log(`[WebSearchAgent] Selected: ${website.name}`);
    console.log(`[WebSearchAgent] Search query: ${searchQuery}`);

    // Launch browser
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    // Navigate to website
    console.log(`[WebSearchAgent] Opening ${website.url}`);
    await page.goto(website.url, { waitUntil: "load", timeout: 30000 });

    // Find and fill search input
    const searchSelectors = [
      "input[type='search']",
      "input[placeholder*='search' i]",
      "input[placeholder*='Search' i]",
      "input[name='q']",
      "input[name='search']",
      'input[aria-label*="search" i]',
      ".search-input",
      "#search",
    ];

    let foundSearchInput = false;

    for (const selector of searchSelectors) {
      try {
        const input = page.locator(selector).first();
        if (await input.isVisible({ timeout: 2000 })) {
          console.log(`[WebSearchAgent] Found search input: ${selector}`);
          await input.fill(searchQuery);
          foundSearchInput = true;

          // Press Enter or click search button
          await input.press("Enter");
          await page.waitForLoadState("load", { timeout: 30000 });
          break;
        }
      } catch {
        // Continue to next selector
      }
    }

    if (!foundSearchInput) {
      console.warn(`[WebSearchAgent] Could not find search input, navigating with URL parameter`);
      // Fallback: navigate with search parameter in URL
      const searchUrl = `${website.url}${website.searchPath}?${website.searchParam}=${encodeURIComponent(searchQuery)}`;
      await page.goto(searchUrl, { waitUntil: "load", timeout: 30000 });
    }

    const finalUrl = page.url();
    const title = await page.title();

    console.log(`[WebSearchAgent] Reached: ${finalUrl}`);
    console.log(`[WebSearchAgent] Title: ${title}`);

    await page.close();

    return {
      ok: true,
      task,
      website: website.name,
      finalUrl,
      title,
      searchQuery,
      message: `Successfully navigated to ${website.name} search results for "${searchQuery}"`,
    };
  } catch (err: any) {
    const error = err.message || String(err);
    console.error(`[WebSearchAgent] Error:`, error);

    return {
      ok: false,
      task,
      website: "Unknown",
      finalUrl: "",
      title: "",
      searchQuery: "",
      error,
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}
