/**
 * Task-aware strategy planning for autonomous agent
 * Maps goal text to specific automation workflows
 */

export type TaskType = "job_search" | "data_extraction" | "form_submission" | "navigation" | "general";

export interface TaskStrategy {
  type: TaskType;
  primaryActions: string[]; // Preferred action types for this task
  formKeywords: string[]; // Keywords to look for in form fields
  extractionPatterns: string[]; // CSS selectors for structured data
  shouldFillForms: boolean;
  shouldExtractStructured: boolean;
}

/**
 * Analyze goal text and determine task type + strategy
 */
export function detectTaskStrategy(goal: string): TaskStrategy {
  const g = goal.toLowerCase();

  // Job search detection
  if (
    g.includes("job") ||
    g.includes("career") ||
    g.includes("hiring") ||
    g.includes("position") ||
    g.includes("employment") ||
    g.includes("vacancy")
  ) {
    return {
      type: "job_search",
      primaryActions: ["type", "submit", "click", "extract"],
      formKeywords: [
        "search",
        "keyword",
        "title",
        "location",
        "city",
        "country",
        "position",
        "role",
        "skill",
        "experience",
        "remote",
        "salary",
      ],
      extractionPatterns: [
        ".job-card",
        "[data-job]",
        ".job-listing",
        ".job-result",
        "[role=article]",
        ".result",
        ".posting",
      ],
      shouldFillForms: true,
      shouldExtractStructured: true,
    };
  }

  // Data extraction (scraping lists, tables, etc.)
  if (
    g.includes("scrape") ||
    g.includes("extract") ||
    g.includes("list") ||
    g.includes("data") ||
    g.includes("table") ||
    g.includes("collect")
  ) {
    return {
      type: "data_extraction",
      primaryActions: ["extract", "scroll", "click"],
      formKeywords: [],
      extractionPatterns: ["table", "ul", "ol", "[role=list]", ".data-table", ".results"],
      shouldFillForms: false,
      shouldExtractStructured: true,
    };
  }

  // Form submission (apply, sign up, contact)
  if (
    g.includes("apply") ||
    g.includes("submit") ||
    g.includes("register") ||
    g.includes("sign up") ||
    g.includes("contact") ||
    g.includes("form")
  ) {
    return {
      type: "form_submission",
      primaryActions: ["type", "select", "click", "submit"],
      formKeywords: ["name", "email", "phone", "message", "subject", "company", "resume", "cv"],
      extractionPatterns: ["form", ".form", "[role=form]"],
      shouldFillForms: true,
      shouldExtractStructured: false,
    };
  }

  // General browsing/navigation
  return {
    type: "general",
    primaryActions: ["navigate", "click", "extract"],
    formKeywords: [],
    extractionPatterns: [],
    shouldFillForms: false,
    shouldExtractStructured: false,
  };
}

/**
 * Detect if a form is relevant to the goal
 */
export function isRelevantForm(
  formText: string,
  formFields: string[],
  strategy: TaskStrategy
): boolean {
  if (!strategy.shouldFillForms) return false;

  const text = formText.toLowerCase();
  const fields = formFields.map((f) => f.toLowerCase());

  // Check if any strategy keywords appear in form text or field names
  for (const kw of strategy.formKeywords) {
    if (text.includes(kw) || fields.some((f) => f.includes(kw))) {
      return true;
    }
  }

  return false;
}

/**
 * Map goal keywords to form field values
 */
export function inferFormFieldValue(
  fieldName: string,
  fieldType: string,
  goal: string,
  strategy: TaskStrategy
): string | null {
  const g = goal.toLowerCase();
  const f = fieldName.toLowerCase();

  // For job searches, extract location/keyword from goal
  if (strategy.type === "job_search") {
    if (f.includes("keyword") || f.includes("search") || f.includes("title") || f.includes("role")) {
      // Extract main keywords (not location words)
      const terms = goal
        .toLowerCase()
        .replace(/\b(in|at|near|remote|hybrid|location|city|country)\b/gi, "")
        .trim()
        .split(/\s+/)
        .filter((t) => t.length > 2)
        .slice(0, 3)
        .join(" ");
      return terms || null;
    }

    if (f.includes("location") || f.includes("city") || f.includes("country") || f.includes("where")) {
      // Try to extract location from goal
      const locMatch =
        g.match(/\b(in|at|near)\s+([a-z\s]+?)(?:\s|$|,)/i) ||
        g.match(/\b(remote|hybrid|anywhere)\b/i);
      if (locMatch) return locMatch[locMatch.length - 1].trim();
      return "Remote"; // Default fallback
    }

    if (fieldType === "checkbox" && (f.includes("remote") || f.includes("hybrid"))) {
      return g.includes("remote") || g.includes("hybrid") ? "on" : null;
    }
  }

  return null;
}

