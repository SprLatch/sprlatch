import { sendJson, handleOptions, getQuery } from "../lib/http.js";
import { runWalletAudit } from "../lib/audit.js";

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  try {
    const q = getQuery(req);
    const address = String(q.address || "").trim();
    if (!address) return sendJson(res, 400, { error: "Missing ?address=<solana-pubkey>" });
    const report = await runWalletAudit(address);
    sendJson(res, 200, report, 15);
  } catch (err) {
    sendJson(res, 400, { error: err.message || "Audit failed" });
  }
}
