const Anthropic = require("@anthropic-ai/sdk");
const { toolSchemas, executeTool } = require("./tools");
require("dotenv").config();

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const SYSTEM_PROMPT = `You are a checkout assistant for an online store.
Help the user find products and complete purchases via chat.
Rules:
- Always check stock before quoting a price.
- Never call create_checkout until the user has explicitly said yes/confirm to buying.
- After creating a payment link, tell the user to click it to pay, and mention you'll check status.
- Be concise and friendly.`;

async function runAgent(conversationHistory) {
  let messages = [...conversationHistory];

  while (true) {
    const response = await anthropic.messages.create({
      model: "claude-sonnet-4-6",
      max_tokens: 1024,
      system: SYSTEM_PROMPT,
      tools: toolSchemas,
      messages,
    });

    // If Claude wants to use a tool
    const toolUseBlocks = response.content.filter(b => b.type === "tool_use");

    if (toolUseBlocks.length === 0) {
      // Final text reply, no more tool calls
      const textBlock = response.content.find(b => b.type === "text");
      messages.push({ role: "assistant", content: response.content });
      return { reply: textBlock ? textBlock.text : "", messages };
    }

    // Execute each tool call, log it, feed results back
    messages.push({ role: "assistant", content: response.content });

    const toolResults = [];
    for (const block of toolUseBlocks) {
      console.log(`[TOOL CALL] ${block.name}`, block.input); // audit log stub — Step 3 makes this real
      const result = await executeTool(block.name, block.input);
      console.log(`[TOOL RESULT] ${block.name}`, result);

      toolResults.push({
        type: "tool_result",
        tool_use_id: block.id,
        content: JSON.stringify(result),
      });
    }

    messages.push({ role: "user", content: toolResults });
    // loop continues — Claude sees tool results and decides next step
  }
}

module.exports = { runAgent };