const { createOrder, createPaymentLink, getPaymentLinkStatus } = require("./razorpay");
const catalog = require("./catalog.json");

// ---- Tool schemas (what the LLM sees) ----
const toolSchemas = [
  {
    name: "search_catalog",
    description: "Search products by name or keyword",
    input_schema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
  {
    name: "check_stock",
    description: "Check stock for a specific product id",
    input_schema: {
      type: "object",
      properties: { productId: { type: "string" } },
      required: ["productId"],
    },
  },
  {
    name: "create_checkout",
    description: "Create a Razorpay order + payment link for a product. Only call this after user has explicitly confirmed they want to buy.",
    input_schema: {
      type: "object",
      properties: { productId: { type: "string" } },
      required: ["productId"],
    },
  },
  {
    name: "check_payment_status",
    description: "Check if a previously created payment link has been paid",
    input_schema: {
      type: "object",
      properties: { linkId: { type: "string" } },
      required: ["linkId"],
    },
  },
];

// ---- Real implementations ----
async function executeTool(name, input) {
  if (name === "search_catalog") {
    const q = input.query.toLowerCase();
    const results = catalog.filter(p => p.name.toLowerCase().includes(q));
    return { results };
  }

  if (name === "check_stock") {
    const product = catalog.find(p => p.id === input.productId);
    if (!product) return { error: "product not found" };
    return { inStock: product.stock > 0, stock: product.stock, price: product.price, name: product.name };
  }

  if (name === "create_checkout") {
    const product = catalog.find(p => p.id === input.productId);
    if (!product) return { error: "product not found" };
    if (product.stock <= 0) return { error: "out of stock" };

    // GUARDRAIL PLACEHOLDER — we'll harden this in Step 3
    const order = await createOrder(product.price, `receipt_${Date.now()}`);
    const link = await createPaymentLink(product.price, product.name);
    return { orderId: order.id, paymentLink: link.short_url, linkId: link.id, amount: product.price };
  }

  if (name === "check_payment_status") {
    const status = await getPaymentLinkStatus(input.linkId);
    return { status };
  }

  return { error: "unknown tool" };
}

module.exports = { toolSchemas, executeTool };