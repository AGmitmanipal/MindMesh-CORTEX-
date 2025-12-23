/**
 * BrowserController
 * Deterministic, budget-friendly tab/page control for MV3 extensions.
 *
 * Notes:
 * - Uses chrome.tabs + chrome.scripting + messaging to content script.
 * - Adds timeouts, retries, and simple waits to make navigation deterministic.
 */

import type { AgentDomSnapshot } from "@shared/extension-types";

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function isRestrictedUrl(url: string): boolean {
  // These schemes / origins are not scriptable by extensions and will cause sendMessage/executeScript failures.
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

function safeText(s: unknown): string {
  return String(s || "").replace(/\s+/g, " ").trim();
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
    promise
      .then((v) => {
        clearTimeout(t);
        resolve(v);
      })
      .catch((e) => {
        clearTimeout(t);
        reject(e);
      });
  });
}

async function withRetries<T>(
  fn: () => Promise<T>,
  retries: number,
  label: string,
  baseDelayMs: number = 250
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (e) {
      attempt++;
      if (attempt > retries) throw e;
      // Simple linear backoff to avoid hammering the page/extension APIs
      await delay(baseDelayMs * attempt);
      // Best-effort debug signal in extension devtools
      console.warn(`BrowserController: retrying ${label} (attempt ${attempt}/${retries})`, e);
    }
  }
}

export class BrowserController {
  async getActiveTabId(): Promise<number> {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const tabId = tabs[0]?.id;
    if (typeof tabId !== "number") throw new Error("No active tab found");
    return tabId;
  }

  async ensureTabId(tabId?: number, startUrl?: string): Promise<number> {
    if (typeof tabId === "number") return tabId;
    if (startUrl) {
      const tab = await chrome.tabs.create({ url: startUrl, active: true });
      if (typeof tab.id !== "number") throw new Error("Failed to create tab");
      await this.waitForNavigationComplete(tab.id, 20000);
      return tab.id;
    }
    return await this.getActiveTabId();
  }

  async waitForNavigationComplete(tabId: number, timeoutMs: number): Promise<void> {
    return await withTimeout(
      new Promise<void>((resolve) => {
        const listener = (updatedTabId: number, info: chrome.tabs.OnUpdatedInfo) => {
          if (updatedTabId !== tabId) return;
          if (info.status === "complete") {
            chrome.tabs.onUpdated.removeListener(listener);
            resolve();
          }
        };
        chrome.tabs.onUpdated.addListener(listener);
      }),
      timeoutMs,
      "waitForNavigationComplete"
    );
  }

  async navigate(tabId: number, url: string, timeoutMs: number, retries: number = 0): Promise<void> {
    if (isRestrictedUrl(url)) {
      throw new Error(`Blocked navigation to restricted URL: ${url}`);
    }
    await withRetries(
      async () => {
        await chrome.tabs.update(tabId, { url });
        await this.waitForNavigationComplete(tabId, timeoutMs);
      },
      retries,
      "navigate"
    );
  }

  async executeScript<T>(
    tabId: number,
    func: (...args: any[]) => T,
    args: any[] = [],
    timeoutMs: number = 15000,
    retries: number = 0
  ): Promise<T> {
    return await withRetries(
      async () => {
        const run = async () => {
          const results = await chrome.scripting.executeScript({
            target: { tabId },
            func,
            args,
          });
          // In MV3, executeScript returns array of results (one per frame). We default to top frame.
          const first = results?.[0]?.result as T;
          return first;
        };
        return await withTimeout(run(), timeoutMs, "executeScript");
      },
      retries,
      "executeScript"
    );
  }

  async waitForSelector(tabId: number, selector: string, timeoutMs: number, pollMs: number = 250): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const exists = await this.executeScript<boolean>(
        tabId,
        (sel: string) => Boolean(document.querySelector(sel)),
        [selector],
        Math.min(5000, timeoutMs)
      );
      if (exists) return true;
      await delay(pollMs);
    }
    return false;
  }

  async click(tabId: number, selector: string, timeoutMs: number, retries: number = 0): Promise<boolean> {
    return await this.executeScript<boolean>(
      tabId,
      (sel: string) => {
        const el = document.querySelector(sel) as HTMLElement | null;
        if (!el) return false;
        try {
          el.scrollIntoView({ block: "center", inline: "center" });
        } catch {}
        el.click();
        return true;
      },
      [selector],
      timeoutMs,
      retries
    );
  }

  async type(
    tabId: number,
    selector: string,
    text: string,
    timeoutMs: number,
    clearFirst: boolean = true,
    retries: number = 0
  ): Promise<boolean> {
    return await this.executeScript<boolean>(
      tabId,
      (sel: string, value: string, clear: boolean) => {
        const el = document.querySelector(sel) as HTMLInputElement | HTMLTextAreaElement | null;
        if (!el) return false;
        try {
          el.scrollIntoView({ block: "center", inline: "center" });
        } catch {}
        if (clear) el.value = "";
        el.value = value;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      },
      [selector, text, clearFirst],
      timeoutMs,
      retries
    );
  }

  async fillForm(tabId: number, fields: Record<string, string>, timeoutMs: number, retries: number = 0): Promise<void> {
    await this.executeScript<void>(
      tabId,
      (f: Record<string, string>) => {
        Object.entries(f).forEach(([selector, value]) => {
          const element = document.querySelector(selector) as HTMLInputElement | HTMLTextAreaElement | null;
          if (!element) return;
          element.value = value;
          element.dispatchEvent(new Event("input", { bubbles: true }));
          element.dispatchEvent(new Event("change", { bubbles: true }));
        });
      },
      [fields],
      timeoutMs,
      retries
    );
  }

  async extractDomSnapshot(tabId: number, timeoutMs: number, retries: number = 0): Promise<AgentDomSnapshot> {
    return await withRetries(
      async () => {
        // If the current tab is a restricted URL, both sendMessage and executeScript will fail.
        try {
          const tab = await chrome.tabs.get(tabId);
          const tabUrl = tab?.url || tab?.pendingUrl || "";
          if (tabUrl && isRestrictedUrl(tabUrl)) {
            throw new Error(`Cannot extract DOM from restricted page: ${tabUrl}`);
          }
        } catch (e) {
          // If tabs.get fails (rare), proceed and let downstream errors surface.
        }

        const run = async () => {
          // 1) Preferred: ask the content script (has better text extraction)
          try {
            const response = await chrome.tabs.sendMessage(tabId, { type: "AGENT_EXTRACT_DOM" });
            const snap = response as any;
            // Some pages may respond with { error }, or malformed payloads; validate.
            if (snap && typeof snap === "object" && typeof snap.url === "string" && typeof snap.title === "string" && typeof snap.mainText === "string") {
              return snap as AgentDomSnapshot;
            }
            if (snap?.error) {
              throw new Error(String(snap.error));
            }
            throw new Error("Invalid snapshot response from content script");
          } catch (e) {
            // 2) Fallback: directly execute a snapshot function in the page context.
            // This avoids "Receiving end does not exist" when the content script isn't available yet.
            const snap = await this.executeScript<AgentDomSnapshot>(
              tabId,
              () => {
                const now = Date.now();
                const url = window.location.href;
                const title = document.title || "Untitled Page";
                const metaDescription =
                  (document.querySelector('meta[name="description"]') as HTMLMetaElement | null)?.content || undefined;

                // Lightweight "readability-like" heuristic: prefer article/main, else body text.
                const candidates = [
                  document.querySelector("article"),
                  document.querySelector("main"),
                  document.body,
                  document.documentElement,
                ].filter(Boolean) as Element[];

                const rawText = (candidates[0] as any)?.innerText || "";
                const mainText = String(rawText).replace(/\s+/g, " ").trim().slice(0, 50_000);
                const snippet = mainText ? mainText.slice(0, 300) : undefined;

                const headings = Array.from(document.querySelectorAll("h1,h2,h3"))
                  .map((h) => (h.textContent || "").replace(/\s+/g, " ").trim())
                  .filter(Boolean)
                  .slice(0, 20);

                const links = Array.from(document.querySelectorAll("a[href]"))
                  .map((a) => {
                    const hrefRaw = (a as HTMLAnchorElement).getAttribute("href") || "";
                    let href = hrefRaw;
                    try {
                      href = new URL(hrefRaw, window.location.href).toString();
                    } catch {}
                    const text = (a.textContent || "").replace(/\s+/g, " ").trim();
                    return { href, text };
                  })
                  .filter((l) => Boolean(l.href) && !l.href.startsWith("javascript:") && !l.href.startsWith("mailto:"))
                  .slice(0, 80);

                return {
                  url,
                  title,
                  metaDescription,
                  snippet,
                  mainText,
                  headings,
                  links,
                  capturedAt: now,
                };
              },
              [],
              timeoutMs
            );

            // Validate fallback result too.
            if (!snap || typeof (snap as any).url !== "string") {
              throw new Error(`Failed to extract DOM snapshot: ${safeText((e as any)?.message || e)}`);
            }
            return snap;
          }
        };

        // Shorter internal timeout so retries have room within per-step time budgets.
        return await withTimeout(run(), timeoutMs, "extractDomSnapshot");
      },
      retries,
      "extractDomSnapshot"
    );
  }
}

export const browserController = new BrowserController();


