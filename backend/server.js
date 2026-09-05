const express = require("express");
const cors = require("cors");
const { createOrder, createPaymentLink, getPaymentLinkStatus } = require("./razorpay");
const catalog = require("./catalog.json");

const path = require("path");
const { runAgent } = require("./agent");

const sessions = {};

const { readAuditLog } = require("./audit");

const { cancelPaymentLink } = require("./razorpay");

const app = express();
app.use(cors());
app.use(express.json());

app.use(express.static(path.resolve(__dirname, "../frontend")));

// Test route: create order + payment link manually
app.post("/test-checkout", async (req, res) => {
  const { productId } = req.body;
  const product = catalog.find(p => p.id === productId);
  if (!product) return res.status(404).json({ error: "not found" });
  if (product.stock <= 0) return res.status(400).json({ error: "out of stock" });

  const order = await createOrder(product.price, `receipt_${Date.now()}`);
  const link = await createPaymentLink(product.price, product.name);

  res.json({ order, paymentLink: link.short_url, linkId: link.id });
});

app.get("/test-status/:linkId", async (req, res) => {
  const status = await getPaymentLinkStatus(req.params.linkId);
  res.json({ status });
});


app.post("/chat", async (req, res) => {
  try {
    const { sessionId, message } = req.body;
    if (!sessions[sessionId]) sessions[sessionId] = [];

    sessions[sessionId].push({ role: "user", parts: [{ text: message }] });

    const { reply, messages } = await runAgent(sessions[sessionId], sessionId); // <-- pass sessionId
    sessions[sessionId] = messages;

    res.json({ reply });
  } catch (error) {
    console.error("Agent error:", error);
    res.status(500).json({ error: error.message || "Internal server error" });
  }
});

// New: view audit trail — this is what you show judges
app.get("/audit/:sessionId", (req, res) => {
  res.json(readAuditLog(req.params.sessionId));
});


// Manual trigger to simulate a payment dying, for demo purposes only
app.post("/test-simulate-failure/:linkId", async (req, res) => {
  const status = await cancelPaymentLink(req.params.linkId);
  res.json({ status });
});

app.listen(process.env.PORT || 4000, () => console.log("running on 4000"));