// backend/audit.js
const fs = require("fs");
const path = require("path");

const LOG_FILE = path.resolve(__dirname, "audit_log.jsonl");

function logEvent(event) {
  const entry = {
    timestamp: new Date().toISOString(),
    ...event,
  };
  fs.appendFileSync(LOG_FILE, JSON.stringify(entry) + "\n");
  console.log(`[AUDIT] ${entry.type}`, entry);
  return entry;
}

function readAuditLog(sessionId) {
  if (!fs.existsSync(LOG_FILE)) return [];
  const lines = fs.readFileSync(LOG_FILE, "utf-8").trim().split("\n").filter(Boolean);
  const entries = lines.map((l) => JSON.parse(l));
  return sessionId ? entries.filter((e) => e.sessionId === sessionId) : entries;
}

module.exports = { logEvent, readAuditLog };