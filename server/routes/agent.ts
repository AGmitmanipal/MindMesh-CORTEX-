import type { RequestHandler } from "express";
import { z } from "zod";
import { searchWeb } from "../services/web-search-agent";

const SearchSchema = z.object({
  task: z.string().min(1, "Task description is required"),
});

export const handleHeadlessAgentRun: RequestHandler = async (req, res) => {
  try {
    const parsed = SearchSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ 
        ok: false, 
        reason: "Invalid request: " + parsed.error.issues[0].message 
      });
    }

    const { task } = parsed.data;
    console.log(`[WebSearchAgent] Task: ${task}`);
    
    const result = await searchWeb(task);
    res.json(result);
  } catch (err: any) {
    console.error("[WebSearchAgent] Error:", err.message);
    res.status(500).json({ 
      ok: false, 
      reason: err.message || "Agent error"
    });
  }
};


