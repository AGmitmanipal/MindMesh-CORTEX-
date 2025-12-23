import { runHeadlessAgent } from "./server/services/headless-agent";

async function test() {
  console.log("Testing headless agent with DuckDuckGo...");
  const result = await runHeadlessAgent({
    goal: "find javascript jobs",
    perStepTimeoutMs: 25000,
    budgets: { maxSteps: 4 },
  });
  console.log("\n=== RESULT ===");
  console.log("Success:", result.ok);
  console.log("Reason:", result.reason);
  console.log("Final URL:", result.finalUrl);
  console.log("Final Score:", result.finalScore);
  console.log("Steps completed:", result.steps.length);
  console.log("\nLast step details:");
  if (result.steps.length > 0) {
    const last = result.steps[result.steps.length - 1];
    console.log("  Step:", last.step);
    console.log("  URL:", last.url);
    console.log("  Title:", last.title);
    console.log("  Outcome:", last.outcome);
    console.log("  Notes:", last.notes);
  }
  
  // Show any errors in logs
  const errors = result.logs.filter(l => l.level === "error");
  if (errors.length > 0) {
    console.log("\n=== ERRORS ===");
    errors.forEach(e => console.log(`- ${e.message}:`, e.data));
  }
}

test().catch(console.error);
