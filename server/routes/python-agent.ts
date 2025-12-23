import type { RequestHandler } from "express";
import { z } from "zod";

const PythonAgentRunSchema = z.object({
  task: z.string().min(1, "Task is required"),
});

function getPythonAgentBaseUrl(): string {
  // Default matches the Python agent we started earlier.
  // Override via env var when needed: PYTHON_AGENT_BASE_URL=http://127.0.0.1:3001
  return process.env.PYTHON_AGENT_BASE_URL || "http://127.0.0.1:3001";
}

export const handlePythonAgentRun: RequestHandler = async (req, res) => {
  const parsed = PythonAgentRunSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      reason: "Invalid request: " + parsed.error.issues[0].message,
    });
  }

  try {
    const baseUrl = getPythonAgentBaseUrl();
    const resp = await fetch(`${baseUrl}/api/agent/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task: parsed.data.task }),
    });

    const text = await resp.text();
    // Forward JSON if possible; otherwise return as error string.
    try {
      const json = JSON.parse(text);
      return res.status(resp.ok ? 200 : resp.status).json(json);
    } catch {
      return res.status(502).json({
        ok: false,
        reason: `Python agent returned non-JSON response (status ${resp.status})`,
        raw: text,
      });
    }
  } catch (err: any) {
    return res.status(502).json({
      ok: false,
      reason: err?.message || "Failed to reach Python agent",
    });
  }
};


