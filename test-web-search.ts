import fetch from "node-fetch";

async function testAgent() {
  const task = "book movie tickets for Inception";
  
  try {
    console.log(`Testing: ${task}\n`);
    
    const response = await fetch("http://localhost:3000/api/agent/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ task }),
    });

    const result = await response.json();
    console.log("Result:", JSON.stringify(result, null, 2));
  } catch (err: any) {
    console.error("Error:", err.message);
  }
}

testAgent();
