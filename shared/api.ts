/**
 * Shared code between client and server
 * Useful to share types between client and server
 * and/or small pure JS functions that can be used on both client and server
 */

/**
 * Example response type for /api/demo
 */
export interface DemoResponse {
  message: string;
}

/**
 * Headless autonomous browsing agent (Playwright) - request/response types
 */
export interface HeadlessAgentBudgets {
  maxSteps: number;
  maxDepth: number;
  maxTabs: number;
  navigationBudget: number;
  clickBudget: number;
  scrollBudget: number;
}

export type HeadlessAgentActionType =
  | "open_tab"
  | "switch_tab"
  | "close_tab"
  | "navigate"
  | "click"
  | "type"
  | "select"
  | "upload_file"
  | "submit"
  | "scroll"
  | "wait_for_selector"
  | "extract";

export interface HeadlessAgentAction {
  type: HeadlessAgentActionType;
  data: Record<string, unknown>;
}

export interface HeadlessAgentStepMemory {
  step: number;
  tabId: number;
  url: string;
  title: string;
  metaDescription?: string;
  snippet?: string;
  extractedText: string;
  extractedData?: Record<string, unknown>;
  action: HeadlessAgentAction;
  outcome: "ok" | "blocked" | "timeout" | "error" | "skipped";
  score: number;
  notes?: string;
  timestamp: number;
}

export type HeadlessAgentLogLevel = "debug" | "info" | "warn" | "error";

export interface HeadlessAgentLogEntry {
  level: HeadlessAgentLogLevel;
  message: string;
  timestamp: number;
  data?: Record<string, unknown>;
}

export interface HeadlessAgentRunRequest {
  goal: string;
  /**
   * Optional. If omitted, the agent will choose a safe default start page based on the goal
   * (currently a deterministic search page).
   */
  startUrl?: string;
  allowlistDomains?: string[];
  dryRun?: boolean;
  perStepTimeoutMs?: number;
  retries?: number;
  budgets?: Partial<HeadlessAgentBudgets>;
}

export interface HeadlessAgentRunResponse {
  ok: boolean;
  reason?: string;
  finalUrl?: string;
  finalScore?: number;
  steps: HeadlessAgentStepMemory[];
  logs: HeadlessAgentLogEntry[];
}