import { chromium, type Browser, type Page } from "playwright";
import type {
  HeadlessAgentBudgets,
  HeadlessAgentLogEntry,
  HeadlessAgentRunRequest,
  HeadlessAgentRunResponse,
  HeadlessAgentStepMemory,
  HeadlessAgentAction,
} from "@shared/api";
import fs from "node:fs";
import path from "node:path";
import { detectTaskStrategy, isRelevantForm, inferFormFieldValue, type TaskStrategy } from "./task-strategies";

function now() {
  return Date.now();
}

function safeDomain(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function normalizeDomain(d: string): string {
  return d.trim().toLowerCase().replace(/^\*\./, "");
}

function isRestrictedUrl(url: string): boolean {
  const u = (url || "").toLowerCase();
  return (
    u.startsWith("chrome://") ||
    u.startsWith("chrome-extension://") ||
    u.startsWith("edge://") ||
    u.startsWith("about:") ||
    u.startsWith("file://") ||
    u.startsWith("view-source:") ||
    u.startsWith("chromewebstore.google.com/") ||
    u.startsWith("https://chromewebstore.google.com/") ||
    u.startsWith("https://chrome.google.com/webstore")
  );
}

function isAllowed(url: string, allowlistDomains?: string[]): boolean {
  if (!allowlistDomains || allowlistDomains.length === 0) return true;
  const host = normalizeDomain(safeDomain(url));
  if (!host) return false;
  return allowlistDomains.map(normalizeDomain).some((d) => host === d || host.endsWith(`.${d}`) || host.includes(d));
}

function tokenizeGoal(goal: string): string[] {
  return goal
    .toLowerCase()
    .split(/[^a-z0-9]+/g)
    .filter((t) => t.length >= 3)
    .slice(0, 24);
}

function scoreText(goalTerms: string[], title: string, meta: string, text: string): number {
  if (goalTerms.length === 0) return 0;
  const hay = `${title} ${meta} ${text}`.toLowerCase();
  let hit = 0;
  for (const t of goalTerms) if (hay.includes(t)) hit++;
  return hit / goalTerms.length;
}

function looksLikeCaptcha(title: string, text: string): boolean {
  const hay = `${title} ${text}`.toLowerCase();
  return (
    hay.includes("captcha") ||
    hay.includes("verify you are human") ||
    hay.includes("unusual traffic") ||
    hay.includes("robot check")
  );
}

function buildDefaultStartUrl(goal: string): string {
  // Deterministic, low-friction starting point that works without credentials.
  // DuckDuckGo tends to have fewer consent walls than Google in headless.
  const q = goal.toLowerCase().includes("job") ? goal : `${goal} jobs`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(q)}`;
}

function existsFile(p: string): boolean {
  try {
    return fs.existsSync(p) && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function existsDir(p: string): boolean {
  try {
    return fs.existsSync(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function findPlaywrightChromiumExecutable(): { executablePath: string; browsersPath?: string } | null {
  const roots: string[] = [];

  const envRoot = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (envRoot) roots.push(envRoot);

  // Common override used in this repo's Windows setup.
  roots.push("D:\\ms-playwright");

  // Default Playwright location on Windows.
  const localAppData = process.env.LOCALAPPDATA;
  if (localAppData) roots.push(path.join(localAppData, "ms-playwright"));

  // Linux/Mac defaults (best-effort).
  const home = process.env.HOME || process.env.USERPROFILE;
  if (home) {
    roots.push(path.join(home, ".cache", "ms-playwright"));
    roots.push(path.join(home, "Library", "Caches", "ms-playwright"));
  }

  // Dedupe + keep only existing dirs
  const uniqueRoots = Array.from(new Set(roots)).filter((r) => Boolean(r) && existsDir(r));

  for (const root of uniqueRoots) {
    // We only need Chromium here.
    const chromiumDirs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name.startsWith("chromium-"))
      .map((d) => path.join(root, d.name));

    for (const cdir of chromiumDirs) {
      // Win: chrome-win64\chrome.exe (what Playwright currently downloads)
      const win64 = path.join(cdir, "chrome-win64", "chrome.exe");
      if (existsFile(win64)) return { executablePath: win64, browsersPath: root };

      // Older win layout (rare)
      const win = path.join(cdir, "chrome-win", "chrome.exe");
      if (existsFile(win)) return { executablePath: win, browsersPath: root };

      // Linux
      const linux = path.join(cdir, "chrome-linux", "chrome");
      if (existsFile(linux)) return { executablePath: linux, browsersPath: root };

      // Mac (Chromium.app)
      const mac = path.join(cdir, "chrome-mac", "Chromium.app", "Contents", "MacOS", "Chromium");
      if (existsFile(mac)) return { executablePath: mac, browsersPath: root };
    }
  }

  return null;
}

async function withRetries<T>(fn: () => Promise<T>, retries: number, logs: HeadlessAgentLogEntry[], label: string): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (e: any) {
      attempt++;
      logs.push({
        level: attempt > retries ? "error" : "warn",
        message: `${label} failed${attempt > retries ? "" : ", retrying"}`,
        timestamp: now(),
        data: { attempt, retries, error: String(e?.message || e) },
      });
      if (attempt > retries) throw e;
      await new Promise((r) => setTimeout(r, 250 * attempt));
    }
  }
}

async function extractSnapshot(page: Page, perStepTimeoutMs: number) {
  return await page
    .evaluate(() => {
      const clean = (s: any) => String(s || "").replace(/\s+/g, " ").trim();
      const url = window.location.href;
      const title = document.title || "Untitled";
      const metaDescription =
        (document.querySelector('meta[name="description"]') as HTMLMetaElement | null)?.content || "";

      // Prefer semantic containers; fall back to body.
      const root =
        document.querySelector("article") ||
        document.querySelector("main") ||
        document.querySelector("[role=main]") ||
        document.body ||
        document.documentElement;

      // Strip common clutter nodes from a cloned tree (readability-lite).
      const clone = root.cloneNode(true) as HTMLElement;
      const junkSelectors = [
        "nav",
        "aside",
        "footer",
        "header",
        "[role=navigation]",
        "[role=banner]",
        "[role=contentinfo]",
        ".advertisement",
        ".ads",
        "[aria-label*=advert]",
      ];
      junkSelectors.forEach((sel) => clone.querySelectorAll(sel).forEach((n) => n.remove()));

      const mainText = clean((clone as any).innerText || "");
      const snippet = mainText ? mainText.slice(0, 300) : "";

      const links = Array.from(document.querySelectorAll("a[href]"))
        .map((a) => {
          const hrefRaw = (a as HTMLAnchorElement).getAttribute("href") || "";
          let href = hrefRaw;
          try {
            href = new URL(hrefRaw, window.location.href).toString();
          } catch {}
          // DuckDuckGo search result links are often redirects: /l/?uddg=<encoded>
          // Resolve them so the planner can choose meaningful targets.
          try {
            const u = new URL(href);
            if (u.hostname.includes("duckduckgo.com") && u.pathname === "/l/") {
              const uddg = u.searchParams.get("uddg");
              if (uddg) href = decodeURIComponent(uddg);
            }
          } catch {}
          const text = clean((a as HTMLAnchorElement).textContent);
          // Deterministic selector: exact-href anchor (best-effort)
          const selector = href ? `a[href="${href.replace(/"/g, '\\"')}"]` : undefined;
          return { href, text, selector };
        })
        .filter((l) => Boolean(l.href) && !l.href.startsWith("javascript:") && !l.href.startsWith("mailto:"))
        .slice(0, 120);

      return { url, title, metaDescription: clean(metaDescription), mainText, snippet, links };
    }, { timeout: perStepTimeoutMs })
    .catch(async () => {
      // If evaluate fails, still return minimal info
      return {
        url: page.url(),
        title: await page.title().catch(() => "Untitled"),
        metaDescription: "",
        mainText: "",
        snippet: "",
        links: [] as Array<{ href: string; text: string; selector?: string }>,
      };
    });
}

type Snapshot = Awaited<ReturnType<typeof extractSnapshot>>;

function planNextAction(params: {
  goalTerms: string[];
  snapshot: Snapshot | null;
  visitedUrls: Set<string>;
  allowlistDomains?: string[];
  budgets: HeadlessAgentBudgets;
  currentDepth: number;
  tabsCount: number;
  needsExtract: boolean;
  taskStrategy: TaskStrategy;
  goal: string;
}): HeadlessAgentAction | null {
  const { goalTerms, snapshot, visitedUrls, allowlistDomains, budgets, currentDepth, tabsCount, needsExtract, taskStrategy, goal } = params;

  // Enforce "extract is an action": after any interaction, plan an extract next.
  if (needsExtract || !snapshot) {
    return { type: "extract", data: { reason: needsExtract ? "post_action" : "initial" } };
  }

  // TASK-AWARE PLANNING: Check if there are relevant forms to fill
  if (taskStrategy.shouldFillForms && snapshot.mainText) {
    const text = snapshot.mainText.toLowerCase();
    // Heuristic: if page contains "search" or form keywords, try to find and fill a search form
    const hasSearchForm =
      text.includes("search") ||
      text.includes("keyword") ||
      text.includes("filter") ||
      taskStrategy.formKeywords.some((kw) => text.includes(kw));

    if (hasSearchForm) {
      // Plan a form-fill action (we'll detect the actual form in the execute phase)
      return {
        type: "type",
        data: {
          reason: "fill_search_form",
          goal,
          taskType: taskStrategy.type,
        },
      };
    }
  }

  const candidates = (snapshot.links || [])
    .filter((l: any) => Boolean(l.href))
    .filter((l: any) => !visitedUrls.has(l.href))
    .filter((l: any) => !isRestrictedUrl(l.href))
    .filter((l: any) => isAllowed(l.href, allowlistDomains));

  if (candidates.length === 0) return null;

  const scored = candidates
    .map((l: any) => {
      const hay = `${l.text} ${l.href}`.toLowerCase();
      let s = 0;
      for (const t of goalTerms) if (hay.includes(t)) s++;
      if (String(l.text || "").trim().length > 0) s += 0.25;
      return { l, s };
    })
    .sort((a, b) => b.s - a.s);

  const best = scored[0]?.l;
  if (!best?.href) return null;

  // If we're deep, prefer opening new tab (reduces depth on current tab and preserves context).
  const canOpenTab = tabsCount < budgets.maxTabs;
  if (currentDepth >= budgets.maxDepth && canOpenTab) {
    return { type: "open_tab", data: { url: best.href, reason: "depth_limit_open_new_tab", anchorText: best.text || "" } };
  }

  // Deterministic preference: navigate by URL (more stable than click).
  return { type: "navigate", data: { url: best.href, reason: "top_scored_link", anchorText: best.text || "" } };
}

export async function runHeadlessAgent(req: HeadlessAgentRunRequest): Promise<HeadlessAgentRunResponse> {
  const logs: HeadlessAgentLogEntry[] = [];
  const steps: HeadlessAgentStepMemory[] = [];

  try {
    const goal = String(req.goal || "").trim();
    const startUrlRaw = String(req.startUrl || "").trim();
    const allowlistDomains = req.allowlistDomains || [];
    const dryRun = Boolean(req.dryRun);
    const perStepTimeoutMs = Math.max(1000, Number(req.perStepTimeoutMs || 15000));
    const retries = Math.max(0, Number(req.retries ?? 1));

    const budgets: HeadlessAgentBudgets = {
      maxSteps: 15,
      maxDepth: 6,
      maxTabs: 3,
      navigationBudget: 10,
      clickBudget: 2,
      scrollBudget: 3,
      ...(req.budgets || {}),
    };

    if (!goal) return { ok: false, reason: "Missing goal", steps, logs };

    const startUrl = startUrlRaw || buildDefaultStartUrl(goal);
    if (isRestrictedUrl(startUrl)) return { ok: false, reason: "Start URL is restricted/unsupported", steps, logs };
    if (!isAllowed(startUrl, allowlistDomains)) return { ok: false, reason: "Start URL blocked by allowlist", steps, logs };

    const goalTerms = tokenizeGoal(goal);
    const visited = new Set<string>();
    const taskStrategy = detectTaskStrategy(goal);
    logs.push({ level: "info", message: "Task strategy detected", timestamp: now(), data: { taskType: taskStrategy.type, shouldFillForms: taskStrategy.shouldFillForms } });

    let browser: Browser | null = null;
    try {
      logs.push({
        level: "info",
        message: "Headless agent run started",
        timestamp: now(),
        data: { goal, startUrl, startUrlProvided: Boolean(startUrlRaw), dryRun, budgets, perStepTimeoutMs, retries, allowlistDomains },
      });

    // DIAGNOSTIC: Test basic network connectivity before attempting the real task
    logs.push({ level: "info", message: "Testing network connectivity with example.com", timestamp: now() });

    try {
      const chromiumExec = findPlaywrightChromiumExecutable();
      if (!chromiumExec) {
        return {
          ok: false,
          reason:
            "Playwright Chromium is not installed or not found. Run: `pnpm dlx playwright install chromium` or set PLAYWRIGHT_BROWSERS_PATH environment variable.",
          steps,
          logs: logs.concat([{ level: "error", message: "Chromium executable not found", timestamp: now(), data: { searchedRoots: [process.env.PLAYWRIGHT_BROWSERS_PATH, "D:\\ms-playwright"].filter(Boolean) } }]),
        };
      }
      
      if (chromiumExec?.browsersPath && !process.env.PLAYWRIGHT_BROWSERS_PATH) {
        // Helps Playwright find other assets (ffmpeg/headless shell) in the same root.
        process.env.PLAYWRIGHT_BROWSERS_PATH = chromiumExec.browsersPath;
      }
      logs.push({
        level: "info",
        message: "Launching Chromium",
        timestamp: now(),
        data: {
          executablePath: chromiumExec?.executablePath,
          browsersPath: process.env.PLAYWRIGHT_BROWSERS_PATH,
          platform: process.platform,
        },
      });
      browser = await chromium.launch({ headless: true, ...(chromiumExec?.executablePath ? { executablePath: chromiumExec.executablePath } : {}) });
    } catch (e: any) {
      const errorMsg = String(e?.message || e);
      logs.push({ level: "error", message: "Failed to launch browser", timestamp: now(), data: { error: errorMsg, nodeEnv: process.env.NODE_ENV } });
      return {
        ok: false,
        reason:
          `Failed to launch Playwright Chromium: ${errorMsg}. Ensure Playwright is properly installed: pnpm dlx playwright install chromium`,
        steps,
        logs,
      };
    }

    const context = await browser.newContext();

    // DIAGNOSTIC: Quick connectivity test
    const testPage = await context.newPage();
    try {
      await testPage.goto("http://example.com", { waitUntil: "load", timeout: 10000 });
      const testUrl = testPage.url();
      logs.push({ level: "info", message: "Network test successful", timestamp: now(), data: { testUrl } });
      await testPage.close();
    } catch (e: any) {
      logs.push({ level: "error", message: "Network test FAILED - cannot reach internet", timestamp: now(), data: { error: String(e?.message || e) } });
      await testPage.close().catch(() => {});
      return { ok: false, reason: `Network connectivity test failed: ${String(e?.message || e)}. Check firewall/DNS/proxy settings.`, steps, logs };
    }

    // --- Tab tracking (explicit) ---
    let nextTabId = 1;
    const tabs = new Map<number, Page>();
    const tabDepth = new Map<number, number>(); // "navigation depth" per tab
    const tabLastSnapshot = new Map<number, Snapshot | null>();
    const tabNeedsExtract = new Map<number, boolean>();

    let currentTabId = nextTabId++;
    const firstPage = await context.newPage();
    tabs.set(currentTabId, firstPage);
    tabDepth.set(currentTabId, 0);
    tabLastSnapshot.set(currentTabId, null);
    tabNeedsExtract.set(currentTabId, true);

    // Safety: JS error detection (per run)
    let jsErrorCount = 0;
    const attachErrorListeners = (page: Page, tabId: number) => {
      page.on("pageerror", (err) => {
        jsErrorCount++;
        logs.push({ level: "warn", message: "Page JS error", timestamp: now(), data: { tabId, error: String(err?.message || err) } });
      });
      page.on("console", (msg) => {
        if (msg.type() === "error") {
          jsErrorCount++;
          logs.push({ level: "warn", message: "Console error", timestamp: now(), data: { tabId, text: msg.text() } });
        }
      });
    };
    attachErrorListeners(firstPage, currentTabId);

    // Budgets
    let navigations = 0;
    let clicks = 0;
    let scrolls = 0;
    let everNavigated = false;

    const visitedUrls = new Set<string>();

    // Deterministic loop: plan → act (one action) → observe (minimal) → evaluate
    for (let step = 1; step <= budgets.maxSteps; step++) {
      const page = tabs.get(currentTabId);
      if (!page) {
        logs.push({ level: "error", message: "No active tab/page", timestamp: now(), data: { currentTabId } });
        break;
      }

      // Hard safety: repeated JS errors
      if (jsErrorCount >= 10) {
        logs.push({ level: "error", message: "Aborting: repeated JS errors", timestamp: now(), data: { jsErrorCount } });
        return { ok: false, reason: "Repeated JS errors", steps, logs };
      }

      const snapshot = tabLastSnapshot.get(currentTabId) || null;
      const needsExtract = Boolean(tabNeedsExtract.get(currentTabId));
      const depth = tabDepth.get(currentTabId) || 0;

      // Step 1 always starts by opening/navigating (one action)
      let action: HeadlessAgentAction;
      if (step === 1) {
        action = { type: "navigate", data: { url: startUrl, reason: "start" } };
      } else {
        action =
          planNextAction({
            goalTerms,
            snapshot,
            visitedUrls,
            allowlistDomains,
            budgets,
            currentDepth: depth,
            tabsCount: tabs.size,
            needsExtract,
            taskStrategy,
            goal,
          }) || { type: "extract", data: { reason: "fallback" } };
      }

      logs.push({ level: "info", message: "Plan", timestamp: now(), data: { step, tabId: currentTabId, action } });

      let outcome: HeadlessAgentStepMemory["outcome"] = "ok";
      let notes: string | undefined;
      let extracted: Snapshot | null = null;
      let score = 0;

      // ACT (exactly one browser action)
      try {
        if (dryRun) {
          outcome = "skipped";
          notes = "dry-run: action not executed";
        } else if (action.type === "navigate") {
          const url = String(action.data.url || "");
          if (!url) throw new Error("navigate missing url");
          if (isRestrictedUrl(url)) {
            outcome = "blocked";
            notes = "blocked: restricted URL";
          } else if (!isAllowed(url, allowlistDomains)) {
            outcome = "blocked";
            notes = "blocked by allowlist";
          } else {
            if (navigations >= budgets.navigationBudget) {
              outcome = "blocked";
              notes = "navigation budget reached";
            } else {
              await withRetries(
                async () => {
                  await page.goto(url, { waitUntil: "load", timeout: perStepTimeoutMs });
                },
                retries,
                logs,
                "navigate"
              );
              navigations++;
              everNavigated = true;
              visitedUrls.add(url);
              tabDepth.set(currentTabId, depth + 1);
              tabNeedsExtract.set(currentTabId, true);
            }
          }
        } else if (action.type === "open_tab") {
          const url = String(action.data.url || "");
          if (!url) throw new Error("open_tab missing url");
          if (isRestrictedUrl(url)) {
            outcome = "blocked";
            notes = "blocked: restricted URL";
          } else if (!isAllowed(url, allowlistDomains)) {
            outcome = "blocked";
            notes = "blocked by allowlist";
          } else if (tabs.size >= budgets.maxTabs) {
            outcome = "blocked";
            notes = "maxTabs reached";
          } else if (navigations >= budgets.navigationBudget) {
            outcome = "blocked";
            notes = "navigation budget reached";
          } else {
            const tabId = nextTabId++;
            const p = await context.newPage();
            tabs.set(tabId, p);
            tabDepth.set(tabId, 0);
            tabLastSnapshot.set(tabId, null);
            tabNeedsExtract.set(tabId, true);
            attachErrorListeners(p, tabId);
            await withRetries(
              async () => {
                await p.goto(url, { waitUntil: "domcontentloaded", timeout: perStepTimeoutMs });
              },
              retries,
              logs,
              "open_tab.navigate"
            );
            navigations++;
            everNavigated = true;
            visitedUrls.add(url);
            currentTabId = tabId; // switch context explicitly
            notes = `opened tab ${tabId}`;
          }
        } else if (action.type === "switch_tab") {
          const tabId = Number(action.data.tabId);
          if (!tabs.has(tabId)) throw new Error(`unknown tabId ${tabId}`);
          currentTabId = tabId;
          tabNeedsExtract.set(currentTabId, true);
        } else if (action.type === "close_tab") {
          const tabId = Number(action.data.tabId);
          const p = tabs.get(tabId);
          if (!p) throw new Error(`unknown tabId ${tabId}`);
          await p.close().catch(() => {});
          tabs.delete(tabId);
          tabDepth.delete(tabId);
          tabLastSnapshot.delete(tabId);
          tabNeedsExtract.delete(tabId);
          if (currentTabId === tabId) {
            // pick another tab deterministically
            const next = Array.from(tabs.keys()).sort((a, b) => a - b)[0];
            currentTabId = next ?? currentTabId;
          }
        } else if (action.type === "wait_for_selector") {
          const selector = String(action.data.selector || "body");
          await withRetries(
            async () => {
              await page.waitForSelector(selector, { timeout: perStepTimeoutMs });
            },
            retries,
            logs,
            "wait_for_selector"
          );
          tabNeedsExtract.set(currentTabId, true);
        } else if (action.type === "scroll") {
          if (scrolls >= budgets.scrollBudget) {
            outcome = "blocked";
            notes = "scroll budget reached";
          } else {
            await withRetries(
              async () => {
                await page.evaluate(() => window.scrollBy(0, Math.max(400, Math.floor(window.innerHeight * 0.8))));
              },
              retries,
              logs,
              "scroll"
            );
            scrolls++;
            tabNeedsExtract.set(currentTabId, true);
          }
        } else if (action.type === "click") {
          if (clicks >= budgets.clickBudget) {
            outcome = "blocked";
            notes = "click budget reached";
          } else {
            const selector = String(action.data.selector || "");
            if (!selector) throw new Error("click missing selector");
            await withRetries(
              async () => {
                await page.click(selector, { timeout: perStepTimeoutMs });
              },
              retries,
              logs,
              "click"
            );
            clicks++;
            tabNeedsExtract.set(currentTabId, true);
          }
        } else if (action.type === "type") {
          // SMART FORM FILLING: If reason is "fill_search_form", detect and fill the form automatically
          if (action.data.reason === "fill_search_form") {
            const formGoal = String(action.data.goal || goal);
            const taskType = String(action.data.taskType || "general");
            
            // Find the most relevant input field on the page
            const formResult = await page.evaluate(
              ({ goalText, taskType }) => {
                const inputs = Array.from(document.querySelectorAll("input[type=text], input[type=search], input:not([type]), textarea"));
                
                // Score each input by relevance
                const scored = inputs.map((inp: any) => {
                  const name = (inp.name || "").toLowerCase();
                  const id = (inp.id || "").toLowerCase();
                  const placeholder = (inp.placeholder || "").toLowerCase();
                  const label = inp.labels?.[0]?.textContent?.toLowerCase() || "";
                  const combined = `${name} ${id} ${placeholder} ${label}`;
                  
                  let score = 0;
                  if (combined.includes("search") || combined.includes("keyword") || combined.includes("query")) score += 3;
                  if (combined.includes("title") || combined.includes("role") || combined.includes("position")) score += 2;
                  if (combined.includes("location") || combined.includes("city")) score += 1;
                  if (inp.type === "search") score += 2;
                  
                  return { inp, score, name, id, placeholder };
                });
                
                scored.sort((a, b) => b.score - a.score);
                const best = scored[0];
                if (!best || best.score === 0) return null;
                
                // Generate a selector
                const el = best.inp as HTMLInputElement;
                const selector = el.id ? `#${el.id}` : el.name ? `input[name="${el.name}"]` : `input[placeholder="${el.placeholder}"]`;
                
                return { selector, fieldName: best.name || best.id || best.placeholder, fieldType: el.type };
              },
              { goalText: formGoal, taskType }
            );
            
            if (formResult) {
              // Infer what to type based on goal and field
              const valueToType = inferFormFieldValue(formResult.fieldName, formResult.fieldType, formGoal, taskStrategy) || formGoal;
              
              await withRetries(
                async () => {
                  await page.fill(formResult.selector, valueToType, { timeout: perStepTimeoutMs });
                },
                retries,
                logs,
                "fill_form_field"
              );
              
              logs.push({ level: "info", message: "Filled form field", timestamp: now(), data: { selector: formResult.selector, value: valueToType } });
              
              // Try to submit the form (look for submit button or press Enter)
              const submitted = await page.evaluate((sel) => {
                const input = document.querySelector(sel) as HTMLInputElement;
                if (!input) return false;
                const form = input.closest("form");
                if (form) {
                  const submitBtn = form.querySelector("button[type=submit], input[type=submit], button:not([type])") as HTMLElement;
                  if (submitBtn) {
                    submitBtn.click();
                    return true;
                  }
                }
                return false;
              }, formResult.selector);
              
              if (submitted) {
                logs.push({ level: "info", message: "Submitted form", timestamp: now() });
                await page.waitForLoadState("load", { timeout: perStepTimeoutMs }).catch(() => {});
                navigations++;
              } else {
                // Fallback: press Enter
                await page.locator(formResult.selector).press("Enter", { timeout: perStepTimeoutMs }).catch(() => {});
                logs.push({ level: "info", message: "Pressed Enter on form field", timestamp: now() });
              }
              
              tabNeedsExtract.set(currentTabId, true);
            } else {
              outcome = "skipped";
              notes = "No relevant form field found";
            }
          } else {
            // Original type action (explicit selector provided)
            const selector = String(action.data.selector || "");
            const text = String(action.data.text || "");
            if (!selector) throw new Error("type missing selector");
            await withRetries(
              async () => {
                await page.fill(selector, text, { timeout: perStepTimeoutMs });
              },
              retries,
              logs,
              "type"
            );
            tabNeedsExtract.set(currentTabId, true);
          }
        } else if (action.type === "select") {
          const selector = String(action.data.selector || "");
          const value = action.data.value as any;
          if (!selector) throw new Error("select missing selector");
          await withRetries(
            async () => {
              await page.selectOption(selector, value, { timeout: perStepTimeoutMs });
            },
            retries,
            logs,
            "select"
          );
          tabNeedsExtract.set(currentTabId, true);
        } else if (action.type === "submit") {
          const selector = String(action.data.selector || "form");
          await withRetries(
            async () => {
              // Prefer clicking an explicit submit control; fallback to form.submit()
              const didClick = await page
                .locator(`${selector} button[type="submit"], ${selector} input[type="submit"]`)
                .first()
                .click({ timeout: perStepTimeoutMs })
                .then(() => true)
                .catch(() => false);
              if (!didClick) {
                await page.locator(selector).evaluate((form: any) => form?.submit?.());
              }
              // Verify some navigation/load happened or DOM settled.
              await page.waitForLoadState("load", { timeout: perStepTimeoutMs }).catch(() => {});
            },
            retries,
            logs,
            "submit"
          );
          tabNeedsExtract.set(currentTabId, true);
        } else if (action.type === "upload_file") {
          const selector = String(action.data.selector || "");
          const filePath = String(action.data.filePath || "");
          if (!selector) throw new Error("upload_file missing selector");
          if (!filePath) throw new Error("upload_file missing filePath");
          await withRetries(
            async () => {
              await page.setInputFiles(selector, filePath, { timeout: perStepTimeoutMs });
            },
            retries,
            logs,
            "upload_file"
          );
          tabNeedsExtract.set(currentTabId, true);
        } else if (action.type === "extract") {
          extracted = await withRetries(
            async () => await extractSnapshot(page, perStepTimeoutMs),
            retries,
            logs,
            "extract"
          );
          tabLastSnapshot.set(currentTabId, extracted);
          tabNeedsExtract.set(currentTabId, false);
        } else {
          outcome = "skipped";
          notes = `unsupported action type: ${action.type}`;
        }
      } catch (e: any) {
        const msg = String(e?.message || e);
        outcome = msg.toLowerCase().includes("timeout") ? "timeout" : "error";
        notes = msg;
      }

      // OBSERVE/EVALUATE: only score when we have extracted content (or reuse last snapshot)
      const snapForScore = extracted || tabLastSnapshot.get(currentTabId) || null;
      const url = snapForScore?.url || page.url();
      const title = snapForScore?.title || (await page.title().catch(() => "Untitled"));
      const metaDescription = snapForScore?.metaDescription || undefined;
      const extractedText = snapForScore?.mainText || "";
      const snippet = snapForScore?.snippet || (extractedText ? extractedText.slice(0, 300) : undefined);

      if (snapForScore && looksLikeCaptcha(title, extractedText)) {
        logs.push({ level: "error", message: "Aborting: CAPTCHA/bot-check detected", timestamp: now(), data: { tabId: currentTabId, url, title } });
        steps.push({
          step,
          tabId: currentTabId,
          url,
          title,
          metaDescription,
          snippet,
          extractedText,
          action,
          outcome: "blocked",
          score: 0,
          notes: "captcha detected",
          timestamp: now(),
        });
        return { ok: false, reason: "CAPTCHA detected", finalUrl: url, steps, logs };
      }

      score = snapForScore ? scoreText(goalTerms, title, metaDescription || "", extractedText) : 0;

      steps.push({
        step,
        tabId: currentTabId,
        url,
        title,
        metaDescription,
        snippet,
        extractedText,
        action,
        outcome,
        score,
        notes,
        timestamp: now(),
      });

      logs.push({ level: "info", message: "Evaluate", timestamp: now(), data: { step, tabId: currentTabId, url, score, outcome } });

      // Fail fast: if we couldn't even start (navigation didn't happen or ended on about:blank), don't claim success.
      if (step === 1 && action.type === "navigate") {
        if (outcome !== "ok" && outcome !== "skipped") {
          const reason = `Failed to navigate to start page: ${notes || outcome}`;
          logs.push({ level: "error", message: "Stopping: start navigation failed", timestamp: now(), data: { outcome, notes, startUrl } });
          return { ok: false, reason, finalUrl: url, steps, logs };
        }
        // Also fail if we ended up on about:blank (means navigation didn't actually work)
        if (url.startsWith("about:")) {
          const reason = `Start navigation resulted in ${url} (likely network/DNS failure)`;
          logs.push({ level: "error", message: "Stopping: start navigation did not reach target", timestamp: now(), data: { url, startUrl, outcome } });
          return { ok: false, reason, finalUrl: url, steps, logs };
        }
      }

      if (score >= 0.85) {
        logs.push({ level: "info", message: "Stopping: goal achieved (high score)", timestamp: now(), data: { score, url } });
        return { ok: true, reason: "high_score", finalUrl: url, finalScore: score, steps, logs };
      }

      // Stop if we can't plan anything else and we've extracted
      const nextSnap = tabLastSnapshot.get(currentTabId) || null;
      const nextAction = planNextAction({
        goalTerms,
        snapshot: nextSnap,
        visitedUrls,
        allowlistDomains,
        budgets,
        currentDepth: tabDepth.get(currentTabId) || 0,
        tabsCount: tabs.size,
        needsExtract: Boolean(tabNeedsExtract.get(currentTabId)),
        taskStrategy,
        goal,
      });
      if (!nextAction) {
        logs.push({ level: "warn", message: "Stopping: no viable next actions", timestamp: now(), data: { visited: visitedUrls.size, tabId: currentTabId } });
        break;
      }
    }

    const final = steps[steps.length - 1];
    if (!dryRun && !everNavigated) {
      const reason = "Navigation never succeeded (still at about:blank). Check network/DNS/firewall or startUrl allowlist.";
      logs.push({ level: "error", message: "Stopping: never navigated", timestamp: now(), data: { startUrl, finalUrl: final?.url } });
      return { ok: false, reason, finalUrl: final?.url, finalScore: final?.score, steps, logs };
    }
    return { ok: true, reason: "limits_or_no_progress", finalUrl: final?.url, finalScore: final?.score, steps, logs };
    } catch (e: any) {
      const errorMsg = String(e?.message || e);
      console.error("[HeadlessAgent] Unexpected error:", errorMsg, e);
      logs.push({ level: "error", message: "Run failed with exception", timestamp: now(), data: { error: errorMsg, stack: e?.stack } });
      return { ok: false, reason: errorMsg, steps, logs };
    } finally {
      try {
        await browser?.close();
      } catch {}
    }
  } catch (e: any) {
    const errorMsg = String(e?.message || e);
    console.error("[HeadlessAgent] Fatal error:", errorMsg, e);
    return { ok: false, reason: errorMsg, steps, logs: logs.concat([{ level: "error", message: "Fatal error", timestamp: now(), data: { error: errorMsg } }]) };
  }
}


