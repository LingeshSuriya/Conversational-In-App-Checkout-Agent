// backend/tools.js — updated sections

const catalog = require("./catalog.json");
const { logEvent } = require("./audit");
const { createOrder, createPaymentLink, getPaymentLinkStatus, cancelPaymentLink } = require("./razorpay");
const { createProposal, validateAndConsumeProposal, MAX_AUTO_APPROVE_AMOUNT, canRetry, recordRetry } = require("./guardrails");

const functionDeclarations = [
  {
    name: "search_catalog",
    description: "Search products by name or keyword",
    parameters: {
      type: "OBJECT",
      properties: { query: { type: "STRING", description: "Search keyword" } },
      required: ["query"],
    },
  },
  {
    name: "check_stock",
    description: "Check stock and details for a specific product ID",
    parameters: {
      type: "OBJECT",
      properties: { productId: { type: "STRING", description: "The product ID like p1, p2" } },
      required: ["productId"],
    },
  },
  {
    name: "propose_checkout",
    description: "Create a purchase PROPOSAL for a product — this does NOT charge anything and does NOT create a real order yet. Call this once the user shows buying intent. It returns a proposalId that must be confirmed via confirm_checkout after the user explicitly says yes.",
    parameters: {
      type: "OBJECT",
      properties: { productId: { type: "STRING", description: "The product ID to purchase" } },
      required: ["productId"],
    },
  },
  {
    name: "confirm_checkout",
    description: "Finalize a purchase using a proposalId from propose_checkout. ONLY call this after the user has explicitly confirmed (said yes/confirm/proceed) to that specific proposal. This is the only tool that actually creates a Razorpay order and payment link.",
    parameters: {
      type: "OBJECT",
      properties: { proposalId: { type: "STRING", description: "The proposal ID to confirm" } },
      required: ["proposalId"],
    },
  },
  {
    name: "check_payment_status",
    description: "Check if a previously created payment link has been paid",
    parameters: {
      type: "OBJECT",
      properties: { linkId: { type: "STRING", description: "The payment link ID" } },
      required: ["linkId"],
    },
  },
  // add to functionDeclarations array
{
  name: "retry_or_escalate_payment",
  description: "Call this when check_payment_status shows a payment as 'cancelled' or 'expired'. It will attempt ONE retry by generating a fresh payment link for the same order. If a retry was already attempted for this link, it will NOT retry again and will instead return an escalation message to relay to the user.",
  parameters: {
    type: "OBJECT",
    properties: {
      linkId: { type: "STRING", description: "The original payment link ID that failed" },
      productId: { type: "STRING", description: "The product ID being purchased" },
      amount: { type: "NUMBER", description: "The order amount in rupees" },
    },
    required: ["linkId", "productId", "amount"],
  },
},
];

async function executeTool(name, input, sessionId) {
  if (name === "search_catalog") {
    const q = (input.query || "").toLowerCase();
    const results = catalog.filter((p) => p.name.toLowerCase().includes(q));
    return {
      results: results.map((p) => ({
        id: p.id, name: p.name, variant: p.variant, price: p.price,
        inStock: p.stock > 0, stock: p.stock,
      })),
    };
  }

  if (name === "check_stock") {
    const product = catalog.find((p) => p.id === input.productId);
    if (!product) return { error: "product not found" };
    return { inStock: product.stock > 0, stock: product.stock, price: product.price, name: product.name, variant: product.variant };
  }

  if (name === "propose_checkout") {
    const product = catalog.find((p) => p.id === input.productId);
    if (!product) return { error: "product not found" };
    if (product.stock <= 0) return { error: "out of stock" };

    const proposalId = createProposal(sessionId, product.id, product.price);

    logEvent({
      type: "PROPOSAL_CREATED",
      sessionId, proposalId, productId: product.id, amount: product.price,
    });

    return {
      proposalId,
      productName: product.name,
      amount: product.price,
      note: product.price > MAX_AUTO_APPROVE_AMOUNT
        ? `Note: this exceeds the auto-approve limit of ₹${MAX_AUTO_APPROVE_AMOUNT} and will be rejected at confirm step.`
        : "Ask the user to confirm before calling confirm_checkout.",
    };
  }

  if (name === "confirm_checkout") {
    const check = validateAndConsumeProposal(sessionId, input.proposalId);

    if (!check.ok) {
      logEvent({
        type: "CHECKOUT_REJECTED",
        sessionId, proposalId: input.proposalId, reason: check.reason,
      });
      return { error: check.reason };
    }

    const { productId, amount } = check.proposal;
    const product = catalog.find((p) => p.id === productId);

    // re-check stock at the last moment — it may have changed
    if (!product || product.stock <= 0) {
      logEvent({ type: "CHECKOUT_FAILED", sessionId, reason: "stock changed to zero before confirm" });
      return { error: "sorry, this item just went out of stock" };
    }

    try {
      const order = await createOrder(amount, `receipt_${Date.now()}`);
      const link = await createPaymentLink(amount, product.name);

      logEvent({
        type: "ORDER_CREATED",
        sessionId, productId, amount,
        orderId: order.id, linkId: link.id,
      });

      return { orderId: order.id, paymentLink: link.short_url, linkId: link.id, amount };
    } catch (err) {
      logEvent({ type: "CHECKOUT_ERROR", sessionId, error: err.message });
      return { error: "payment link creation failed, please try again" };
    }
  }

  // replace the existing check_payment_status block in executeTool

if (name === "check_payment_status") {
  const status = await getPaymentLinkStatus(input.linkId);
  logEvent({ type: "STATUS_CHECKED", sessionId, linkId: input.linkId, status });

  const needsAction = status === "cancelled" || status === "expired";
  return {
    status,
    guidance: needsAction
      ? "This payment did not go through. Call retry_or_escalate_payment with this linkId, the productId, and amount."
      : status === "paid"
      ? "Payment successful — confirm this to the user."
      : "Payment is still pending — the user hasn't completed it yet.",
  };
}

  // add to executeTool function, alongside the other `if (name === ...)` blocks

if (name === "retry_or_escalate_payment") {
  const { linkId, productId, amount } = input;

  if (!canRetry(linkId)) {
    logEvent({
      type: "PAYMENT_ESCALATED",
      sessionId, linkId, productId, amount,
      reason: "retry limit reached",
    });
    return {
      escalated: true,
      message: "This payment has failed twice. It's been flagged for manual follow-up — no further automatic retries.",
    };
  }

  const product = catalog.find((p) => p.id === productId);
  if (!product || product.stock <= 0) {
    logEvent({ type: "RETRY_ABORTED", sessionId, linkId, reason: "stock unavailable at retry time" });
    return { escalated: true, message: "This item went out of stock, so we can't retry this order." };
  }

  try {
    recordRetry(linkId);
    const order = await createOrder(amount, `retry_receipt_${Date.now()}`);
    const link = await createPaymentLink(amount, product.name);

    logEvent({
      type: "PAYMENT_RETRIED",
      sessionId, originalLinkId: linkId,
      newOrderId: order.id, newLinkId: link.id, amount,
    });

    return {
      retried: true,
      newPaymentLink: link.short_url,
      newLinkId: link.id,
      message: "Generated a fresh payment link for you to try again.",
    };
  } catch (err) {
    logEvent({ type: "RETRY_ERROR", sessionId, linkId, error: err.message });
    return { escalated: true, message: "Retry failed due to a system error. This has been flagged for manual follow-up." };
  }
}

  return { error: "unknown tool" };
}

module.exports = { functionDeclarations, executeTool };