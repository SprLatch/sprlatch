const DEFAULT_FALLBACK = "https://solana-rpc.publicnode.com";

export function getRpcUrl() {
  const url = (process.env.HELIUS_RPC || process.env.SOLANA_RPC_URL || DEFAULT_FALLBACK).trim();
  return url || DEFAULT_FALLBACK;
}

export function getSecondaryRpcUrl() {
  return (process.env.SECONDARY_RPC || DEFAULT_FALLBACK).trim();
}

export async function rpcCall(method, params = [], { timeoutMs = 9000, url } = {}) {
  const target = url || getRpcUrl();
  const res = await fetch(target, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(body.error.message || JSON.stringify(body.error));
  return body.result;
}

export async function broadcastRawTxDual(base64Tx) {
  const payload = [base64Tx, { encoding: "base64", skipPreflight: false, preflightCommitment: "confirmed", maxRetries: 2 }];
  const primary = getRpcUrl();
  const secondary = getSecondaryRpcUrl();
  if (secondary && secondary !== primary) {
    rpcCall("sendTransaction", payload, { url: secondary, timeoutMs: 8000 }).catch(() => {});
  }
  return rpcCall("sendTransaction", payload, { url: primary, timeoutMs: 12000 });
}

export function rpcProviderLabel() {
  const u = getRpcUrl();
  if (u.includes("helius-rpc.com")) return "mainnet-helius";
  if (u.includes("publicnode.com")) return "mainnet-publicnode";
  return "mainnet-custom";
}
