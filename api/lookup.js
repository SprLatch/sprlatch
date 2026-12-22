import { sendJson, handleOptions, getQuery } from "../lib/http.js";
import { rpcCall } from "../lib/rpc.js";
import {
  deriveTreeAddress,
  deriveSplAssetRegistry,
  deriveSplAssetVault,
  deriveNullifierPda,
  deriveUserRecordPda,
  decodeSplAssetRegistry,
  decodeUserRecord,
  isValidPubkey,
} from "../lib/spr.js";

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  try {
    const q = getQuery(req);
    const type = String(q.type || "").trim().toLowerCase();
    const val = String(q.q || "").trim();
    if (!type || !val) return sendJson(res, 400, { error: "Provide ?type=mint|nullifier|user&q=<value>" });

    if (type === "mint") {
      if (!isValidPubkey(val)) return sendJson(res, 400, { error: "Invalid SPL mint address" });
      const regPda = deriveSplAssetRegistry(val);
      const vaultPda = deriveSplAssetVault(val);
      const [regInfo, vaultBal] = await Promise.all([
        rpcCall("getAccountInfo", [regPda.toBase58(), { encoding: "base64" }]),
        rpcCall("getTokenAccountBalance", [vaultPda.toBase58(), { commitment: "confirmed" }]).catch(() => null),
      ]);
      const decoded = regInfo?.value?.data?.[0]
        ? decodeSplAssetRegistry(Buffer.from(regInfo.value.data[0], "base64"))
        : null;
      return sendJson(res, 200, {
        type: "mint",
        mint: val,
        registered: Boolean(decoded),
        registryPda: regPda.toBase58(),
        vaultPda: vaultPda.toBase58(),
        assetId: decoded?.assetId ?? null,
        shieldedBalance: vaultBal?.value?.uiAmountString || "0",
        decimals: vaultBal?.value?.decimals ?? null,
      }, 20);
    }

    if (type === "nullifier") {
      const treeId = Math.max(0, Math.min(65535, Number(q.treeId || 0) || 0));
      const treePda = deriveTreeAddress(treeId);
      const nullPda = deriveNullifierPda(treePda, val);
      const info = await rpcCall("getAccountInfo", [
        nullPda.toBase58(),
        { encoding: "base64", commitment: "confirmed" },
      ]);
      return sendJson(res, 200, {
        type: "nullifier",
        treeId,
        treePda: treePda.toBase58(),
        nullifierHex: val.replace(/^0x/i, "").toLowerCase(),
        nullifierPda: nullPda.toBase58(),
        status: info?.value ? "SPENT" : "UNSPENT",
        existsOnChain: Boolean(info?.value),
        lamports: info?.value?.lamports || 0,
      }, 10);
    }

    if (type === "user") {
      if (!isValidPubkey(val)) return sendJson(res, 400, { error: "Invalid Solana wallet address" });
      const [recordPda, bump] = deriveUserRecordPda(val);
      const info = await rpcCall("getAccountInfo", [recordPda.toBase58(), { encoding: "base64", commitment: "confirmed" }]);
      const decoded = info?.value?.data?.[0]
        ? decodeUserRecord(Buffer.from(info.value.data[0], "base64"))
        : null;
      return sendJson(res, 200, {
        type: "user",
        owner: val,
        recordPda: recordPda.toBase58(),
        bump,
        registered: Boolean(decoded),
        record: decoded,
      }, 10);
    }

    sendJson(res, 400, { error: "Unknown type; use mint, nullifier, or user" });
  } catch (err) {
    sendJson(res, 400, { error: err.message || "Lookup failed" });
  }
}
