import { PublicKey } from "@solana/web3.js";
import { rpcCall } from "./rpc.js";
import {
  TOKEN_PROGRAM_ID,
  TOKEN_2022_PROGRAM_ID,
  deriveUserRecordPda,
  decodeUserRecord,
  isValidPubkey,
} from "./spr.js";

// Well-known public Solana CEX hot wallets (for transparent funding-leak heuristics)
const KNOWN_CEX = new Map([
  ["5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", "Binance"],
  ["9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", "Binance 2"],
  ["2ojv9BAiHUrvsm9gxDe7fJSzbNZSJcxZvf8dqmWGHG8S", "Binance 3"],
  ["H8sMJSCQxfKiFTCfDR3DUMLPwcRbM61LGFJ8N4dK3WjS", "Coinbase"],
  ["GJRs4FwHtemZ5ZE9x3FNvJ8TMwitKTh21yxdRPqn7npE", "Coinbase 2"],
  ["u6PJ8DtQuPFnfmwHbGFULQ4u4EgjDiyYKjVEsynXq2w", "Gate.io"],
  ["ASTyfSima4LLAdDgoFGkgqoKowG1LZFDr9fAQrg7iaJZ", "MEXC"],
  ["5VCwKtCXgCJ6kit5FybXjvriW3xELsFDhYrPSqtJNmcD", "OKX"],
  ["AC5RDfQFmDS1deWZos921JfqscXdByf8BKHs5ACWjtW2", "Bybit"],
  ["BmFdpraQhkiDQE6SnfG5omcA1VwzqfXrwtNYBwWTymy6", "KuCoin"],
  ["FWznbcNXWQuHTawe9RxvQ2LdCENssh12dsznf4RiouN5", "Kraken"],
]);

export async function runWalletAudit(address) {
  if (!isValidPubkey(address)) throw new Error("Invalid Solana wallet address");
  const owner = new PublicKey(address);
  const [userRecordPda] = deriveUserRecordPda(owner);

  const [balRes, regRes, sigsRes, tokRes, tok22Res] = await Promise.all([
    rpcCall("getBalance", [address, { commitment: "confirmed" }]).catch(() => ({ value: 0 })),
    rpcCall("getAccountInfo", [userRecordPda.toBase58(), { encoding: "base64", commitment: "confirmed" }]).catch(() => ({ value: null })),
    rpcCall("getSignaturesForAddress", [address, { limit: 25, commitment: "confirmed" }]).catch(() => []),
    rpcCall("getTokenAccountsByOwner", [address, { programId: TOKEN_PROGRAM_ID.toBase58() }, { encoding: "jsonParsed" }]).catch(() => ({ value: [] })),
    rpcCall("getTokenAccountsByOwner", [address, { programId: TOKEN_2022_PROGRAM_ID.toBase58() }, { encoding: "jsonParsed" }]).catch(() => ({ value: [] })),
  ]);

  const solBalance = (balRes?.value || 0) / 1e9;
  const sigs = Array.isArray(sigsRes) ? sigsRes : [];
  const tokenAccounts = [...(tokRes?.value || []), ...(tok22Res?.value || [])];
  const nonZeroTokens = tokenAccounts
    .map((t) => t.account?.data?.parsed?.info)
    .filter((i) => i && Number(i.tokenAmount?.uiAmount || 0) > 0)
    .map((i) => ({ mint: i.mint, amount: i.tokenAmount.uiAmountString }));

  let registry = null;
  if (regRes?.value?.data?.[0]) {
    try {
      registry = decodeUserRecord(Buffer.from(regRes.value.data[0], "base64"));
    } catch {
      registry = null;
    }
  }

  // Sample up to 6 recent transactions for real counterparty/CEX/fee-payer clustering
  const sampleSigs = sigs.slice(0, 6).map((s) => s.signature);
  const txResults = await Promise.all(
    sampleSigs.map((sig) =>
      rpcCall("getTransaction", [sig, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]).catch(() => null)
    )
  );

  const peerCounts = new Map();
  const cexHits = new Map();
  const externalPayers = new Set();

  for (const tx of txResults) {
    if (!tx?.transaction?.message?.accountKeys) continue;
    const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
    const payer = keys[0];
    if (payer && payer !== address) externalPayers.add(payer);
    for (const k of keys) {
      if (!k || k === address) continue;
      if (KNOWN_CEX.has(k)) cexHits.set(KNOWN_CEX.get(k), k);
      if (k !== "11111111111111111111111111111111" && !k.startsWith("ComputeBudget") && !k.startsWith("Token")) {
        peerCounts.set(k, (peerCounts.get(k) || 0) + 1);
      }
    }
  }

  const repeatedPeers = [...peerCounts.entries()]
    .filter(([, count]) => count >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([addr, count]) => ({ address: addr, count }));

  // Compute deterministic, transparent exposure score (100 = best privacy, 0 = heavily exposed)
  const findings = [];
  let score = 100;

  if (!registry) {
    score -= 22;
    findings.push({
      severity: "high",
      code: "NOT_REGISTERED",
      title: "Not registered in Zolana User Registry",
      detail: `No account at ${userRecordPda.toBase58()}. You cannot receive encrypted notes by Solana address until registered.`,
      action: "Register on Identity tab",
    });
  } else {
    findings.push({
      severity: "ok",
      code: "REGISTERED",
      title: "Zolana User Registry active",
      detail: `Viewing key committed on-chain (${registry.viewingPublicKeyHex.slice(0, 12)}...).`,
      action: "Backup viewing key",
    });
  }

  if (cexHits.size > 0) {
    const names = [...cexHits.keys()];
    score -= Math.min(28, 18 + (names.length - 1) * 5);
    findings.push({
      severity: "high",
      code: "CEX_LINK",
      title: `Linked to ${names.join(", ")} hot wallet${names.length > 1 ? "s" : ""}`,
      detail: "Direct on-chain touchpoints link this address to KYC exchange withdrawals/deposits.",
      action: "Route payouts through a fresh Claim Link",
    });
  }

  if (externalPayers.size > 0) {
    score -= Math.min(18, externalPayers.size * 6);
    findings.push({
      severity: "medium",
      code: "EXTERNAL_PAYER",
      title: `${externalPayers.size} external fee payer${externalPayers.size > 1 ? "s" : ""} seen in recent txs`,
      detail: "Shared gas funding ties multiple wallets together in chain-analysis graphs.",
      action: "Fund via isolated Claim Link",
    });
  }

  if (repeatedPeers.length > 0) {
    score -= Math.min(16, repeatedPeers.length * 4);
    findings.push({
      severity: "medium",
      code: "REPEATED_PEERS",
      title: `${repeatedPeers.length} repeated account cluster${repeatedPeers.length > 1 ? "s" : ""}`,
      detail: "Reusing the same addresses/programs across consecutive txs leaks behavioral patterns.",
      action: "Use one-time Claim Links per recipient",
    });
  }

  if (nonZeroTokens.length >= 3) {
    score -= Math.min(16, nonZeroTokens.length * 2);
    findings.push({
      severity: "medium",
      code: "TOKEN_FINGERPRINT",
      title: `${nonZeroTokens.length} public SPL balances visible`,
      detail: "Distinct token combinations uniquely fingerprint wallets across apps and explorers.",
      action: "Keep working SOL separate from public holdings",
    });
  }

  if (sigs.length >= 25) {
    score -= 8;
    findings.push({
      severity: "low",
      code: "HIGH_TX_HISTORY",
      title: "Active public history (25+ recent signatures)",
      detail: "High activity increases timing correlation against deposits and withdrawals.",
      action: "Batch funding and break timing links",
    });
  }

  score = Math.max(5, Math.min(100, score));
  const grade = score >= 80 ? "A" : score >= 60 ? "B" : score >= 40 ? "C" : "D";

  return {
    address,
    solBalance: Number(solBalance.toFixed(6)),
    score,
    grade,
    sampledTxs: txResults.filter(Boolean).length,
    recentSigCount: sigs.length,
    publicTokenCount: nonZeroTokens.length,
    topTokens: nonZeroTokens.slice(0, 8),
    cexTouchpoints: [...cexHits.entries()].map(([exchange, wallet]) => ({ exchange, wallet })),
    externalPayers: [...externalPayers].slice(0, 5),
    repeatedPeers,
    registryPda: userRecordPda.toBase58(),
    registered: Boolean(registry),
    registry,
    findings,
  };
}
