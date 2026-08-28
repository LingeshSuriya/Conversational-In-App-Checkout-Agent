const express = require("express")
const cors = require("cors")
const catalog = require("./catalog.json")
const { createOrder, createPaymentLink, getPaymentLinkStatus } = require("./razorpay");

const app  = express()
app.use(cors());
app.use(express.json());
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

app.listen(process.env.PORT || 4000, () => console.log("running on 4000"));