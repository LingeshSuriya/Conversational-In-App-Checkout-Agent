require("dotenv").config();
const Razorpay = require("razorpay")

console.log("Loaded Keys:", {
  key_id: process.env.RAZORPAY_KEY_ID ? "Found" : "MISSING",
  key_secret: process.env.RAZORPAY_KEY_SECRET ? "Found" : "MISSING"
});

const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
})

console.log("Razorpay Instance Initialized:", {
  orders: !!razorpay.orders,
  paymentLink: !!razorpay.paymentLink
});

async function createOrder(amountInRupees,receipt){
    const order = await razorpay.orders.create({
        amount: amountInRupees * 100,
        currency: "INR",
        receipt,
    })
    return order;
}

async function createPaymentLink(amountInRupees, description, customerName){
    const link =await razorpay.paymentLink.create({
        amount: amountInRupees * 100,
        currency: "INR",
        description,
        customer: { name: customerName || "Test User" },
        notify: { sms: false, email: false },
    });
    return link;
}

async function getPaymentLinkStatus(paymentLinkId) {
  const link = await razorpay.paymentLink.fetch(paymentLinkId);
  return link.status; // "created" | "paid" | "cancelled" | "expired"
}
// add to razorpay.js

async function cancelPaymentLink(paymentLinkId) {
  const link = await razorpay.paymentLink.cancel(paymentLinkId);
  return link.status; // "cancelled"
}

module.exports = { createOrder, createPaymentLink, getPaymentLinkStatus, cancelPaymentLink };