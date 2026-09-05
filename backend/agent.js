const path = require("path");
require("dotenv").config({ path: path.resolve(__dirname, ".env") });
const { GoogleGenAI } = require("@google/genai");
const { functionDeclarations, executeTool } = require("./tools");

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const SYSTEM_INSTRUCTION = `You are a checkout assistant for an online store. Help the user find products and complete purchases via chat.
Rules:
- search_catalog returns real-time stock and pricing; do not call check_stock if you already have that data from search_catalog.
- To start a purchase, call propose_checkout — this only creates a proposal, it does NOT charge the user.
- Show the user the price and ask them to explicitly confirm (yes/confirm) before proceeding.
- Only call confirm_checkout after explicit user confirmation, passing the exact proposalId from propose_checkout.
- If confirm_checkout returns an error (e.g. limit exceeded, expired), explain it plainly to the user — never pretend it succeeded.
- If the user says their payment failed, or asks you to check status, call check_payment_status.
- If check_payment_status shows the payment as cancelled or expired, call retry_or_escalate_payment. If it returns a new link, share it. If it returns an escalation message, tell the user plainly that automatic retries are exhausted and a human will follow up — do not make up a fix.
- Be concise and friendly.`;

// backend/agent.js — updated runAgent signature and tool-call block

async function runAgent(history, sessionId) {
  const contents = [...history];
  let iterations = 0;

  while (iterations < 6) {
    iterations++;

    const response = await ai.models.generateContent({
      model: "gemini-3.6-flash",
      contents,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        tools: [{ functionDeclarations }],
      },
    });

    const candidate = response.candidates?.[0];
    if (!candidate || !candidate.content) {
      throw new Error("No response content received from LLM");
    }

    const parts = candidate.content.parts || [];
    const functionCalls = parts.filter((p) => p.functionCall);

    if (functionCalls.length === 0) {
      const textPart = parts.find((p) => p.text);
      contents.push(candidate.content);
      return { reply: textPart ? textPart.text : "No reply generated.", messages: contents };
    }

    contents.push(candidate.content);

    const functionResponses = [];
    for (const call of functionCalls) {
      const { name, args } = call.functionCall;
      console.log(`[TOOL CALL] ${name}:`, args);

      const result = await executeTool(name, args || {}, sessionId); // <-- sessionId passed here
      console.log(`[TOOL RESULT] ${name}:`, result);

      functionResponses.push({
        functionResponse: { name, response: { output: result } },
      });
    }

    contents.push({ role: "user", parts: functionResponses });
  }

  throw new Error("Agent loop timed out: too many tool iterations.");
}
async function callGeminiWithRetry(params, retries = 3, delay = 1500) {
  for (let i = 0; i < retries; i++) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      const isUnavailable = err.status === 503 || (err.message && err.message.includes("503"));
      if (isUnavailable && i < retries - 1) {
        console.warn(`[GEMINI 503] Model busy. Retrying attempt ${i + 1}/${retries} in ${delay}ms...`);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw err;
    }
  }
}
module.exports = { runAgent };