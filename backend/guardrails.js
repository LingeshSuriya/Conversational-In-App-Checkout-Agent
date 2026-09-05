// backend/guardrails.js
const MAX_AUTO_APPROVE_AMOUNT = 5000;   // ₹ — hard ceiling, not LLM-decided
const MAX_ORDERS_PER_SESSION = 3;       // rate limit per chat session
const PROPOSAL_EXPIRY_MS = 5 * 60 * 1000; // proposals expire after 5 min
// add to guardrails.js

const MAX_RETRIES_PER_PROPOSAL = 1;

// in-memory store: originalLinkId -> retry count
const retryCounts = {};

// in-memory store: proposalId -> { productId, amount, sessionId, createdAt }
const pendingProposals = {};

// in-memory store: sessionId -> order count
const sessionOrderCounts = {};

function createProposal(sessionId, productId, amount) {
  const proposalId = `prop_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  pendingProposals[proposalId] = { sessionId, productId, amount, createdAt: Date.now() };
  return proposalId;
}

function validateAndConsumeProposal(sessionId, proposalId) {
  const proposal = pendingProposals[proposalId];

  if (!proposal) return { ok: false, reason: "no such proposal (may have expired or already used)" };
  if (proposal.sessionId !== sessionId) return { ok: false, reason: "proposal does not belong to this session" };
  if (Date.now() - proposal.createdAt > PROPOSAL_EXPIRY_MS) {
    delete pendingProposals[proposalId];
    return { ok: false, reason: "proposal expired, ask user to reconfirm" };
  }
  if (proposal.amount > MAX_AUTO_APPROVE_AMOUNT) {
    return { ok: false, reason: `amount ₹${proposal.amount} exceeds auto-approve limit of ₹${MAX_AUTO_APPROVE_AMOUNT}` };
  }

  const currentCount = sessionOrderCounts[sessionId] || 0;
  if (currentCount >= MAX_ORDERS_PER_SESSION) {
    return { ok: false, reason: `session order limit (${MAX_ORDERS_PER_SESSION}) reached` };
  }

  // consume it — one-time use, prevents double-charging on retry/replay
  delete pendingProposals[proposalId];
  sessionOrderCounts[sessionId] = currentCount + 1;

  return { ok: true, proposal };
}


function canRetry(linkId) {
  const count = retryCounts[linkId] || 0;
  return count < MAX_RETRIES_PER_PROPOSAL;
}

function recordRetry(linkId) {
  retryCounts[linkId] = (retryCounts[linkId] || 0) + 1;
  return retryCounts[linkId];
}

module.exports = {
  MAX_AUTO_APPROVE_AMOUNT,
  MAX_ORDERS_PER_SESSION,
  MAX_RETRIES_PER_PROPOSAL,
  createProposal,
  validateAndConsumeProposal,
  canRetry,
  recordRetry,
};
