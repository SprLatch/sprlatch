import { sendJson, handleOptions, readJsonBody, getQuery } from "../lib/http.js";
import { rpcCall, broadcastRawTxDual } from "../lib/rpc.js";
import { isValidPubkey } from "../lib/spr.js";

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  try {
    if (req.method === "GET") {
      const q = getQuery(req);
      const op = String(q.op || "blockhash");
      if (op === "balance") {
        const address = String(q.address || "").trim();
        if (!isValidPubkey(address)) return sendJson(res, 400, { error: "Invalid address" });
        const bal = await rpcCall("getBalance", [address, { commitment: "confirmed" }]);
        return sendJson(res, 200, {
          address,
          lamports: bal?.value || 0,
          sol: Number(((bal?.value || 0) / 1e9).toFixed(9)),
        });
      }
      if (op === "status") {
        const sig = String(q.sig || "").trim();
        if (!sig || sig.length < 40) return sendJson(res, 400, { error: "Invalid signature" });
        const r = await rpcCall("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]);
        const s = r?.value?.[0] || null;
        return sendJson(res, 200, {
          signature: sig,
          status: s?.confirmationStatus || "pending",
          slot: s?.slot || null,
          err: s?.err || null,
        });
      }
      const bh = await rpcCall("getLatestBlockhash", [{ commitment: "confirmed" }]);
      return sendJson(res, 200, {
        blockhash: bh?.value?.blockhash,
        lastValidBlockHeight: bh?.value?.lastValidBlockHeight,
      });
    }

    if (req.method === "POST") {
      const body = await readJsonBody(req);
      const tx = String(body.tx || "").trim();
      if (!tx || tx.length < 60 || tx.length > 3000) {
        return sendJson(res, 400, { error: "Invalid base64 transaction payload" });
      }
      const signature = await broadcastRawTxDual(tx);
      return sendJson(res, 200, { signature });
    }

    sendJson(res, 405, { error: "Method not allowed" });
  } catch (err) {
    sendJson(res, 400, { error: err.message || "TX relay error" });
  }
}
