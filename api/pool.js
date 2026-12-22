import { sendJson, handleOptions } from "../lib/http.js";
import { rpcCall, rpcProviderLabel } from "../lib/rpc.js";
import {
  SHIELDED_POOL_PROGRAM_ID,
  USER_REGISTRY_PROGRAM_ID,
  SOL_INTERFACE,
  USDC_MINT,
  KNOWN_MINTS,
  deriveProtocolConfig,
  deriveTreeAddress,
  deriveSplAssetCounter,
  deriveSplAssetRegistry,
  deriveSplAssetVault,
  decodeSplAssetCounter,
  decodeProtocolConfig,
} from "../lib/spr.js";

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  try {
    const protocolConfigPda = deriveProtocolConfig();
    const tree0Pda = deriveTreeAddress(0);
    const splCounterPda = deriveSplAssetCounter();
    const usdcVaultPda = deriveSplAssetVault(USDC_MINT);

    const [slot, solBal, treeInfo, protoInfo, counterInfo, usdcBal, poolProg, regProg] = await Promise.all([
      rpcCall("getSlot", [{ commitment: "confirmed" }]),
      rpcCall("getBalance", [SOL_INTERFACE.toBase58(), { commitment: "confirmed" }]),
      rpcCall("getAccountInfo", [tree0Pda.toBase58(), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]),
      rpcCall("getAccountInfo", [protocolConfigPda.toBase58(), { encoding: "base64" }]),
      rpcCall("getAccountInfo", [splCounterPda.toBase58(), { encoding: "base64" }]),
      rpcCall("getTokenAccountBalance", [usdcVaultPda.toBase58(), { commitment: "confirmed" }]).catch(() => null),
      rpcCall("getAccountInfo", [SHIELDED_POOL_PROGRAM_ID.toBase58(), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]),
      rpcCall("getAccountInfo", [USER_REGISTRY_PROGRAM_ID.toBase58(), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]),
    ]);

    const splAssetCount = counterInfo?.value?.data?.[0]
      ? decodeSplAssetCounter(Buffer.from(counterInfo.value.data[0], "base64")).nextId
      : null;
    const protocolConfig = protoInfo?.value?.data?.[0]
      ? decodeProtocolConfig(Buffer.from(protoInfo.value.data[0], "base64"))
      : null;

    // Fetch live shielded vault status for well-known SPL assets in parallel
    const knownChecks = await Promise.all(
      KNOWN_MINTS.map(async (m) => {
        const reg = deriveSplAssetRegistry(m.mint);
        const vault = deriveSplAssetVault(m.mint);
        const [rInfo, vBal] = await Promise.all([
          rpcCall("getAccountInfo", [reg.toBase58(), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]).catch(() => null),
          rpcCall("getTokenAccountBalance", [vault.toBase58(), { commitment: "confirmed" }]).catch(() => null),
        ]);
        return {
          symbol: m.symbol,
          mint: m.mint,
          registered: Boolean(rInfo?.value),
          registryPda: reg.toBase58(),
          vaultPda: vault.toBase58(),
          balance: vBal?.value?.uiAmountString || "0",
        };
      })
    );

    sendJson(
      res,
      200,
      {
        network: "mainnet-beta",
        rpc: rpcProviderLabel(),
        slot,
        checkedAt: new Date().toISOString(),
        programs: {
          shieldedPool: SHIELDED_POOL_PROGRAM_ID.toBase58(),
          shieldedPoolExecutable: Boolean(poolProg?.value?.executable),
          userRegistry: USER_REGISTRY_PROGRAM_ID.toBase58(),
          userRegistryExecutable: Boolean(regProg?.value?.executable),
        },
        tvl: {
          solInterface: SOL_INTERFACE.toBase58(),
          solShielded: Number(((solBal?.value || 0) / 1e9).toFixed(4)),
          usdcVault: usdcVaultPda.toBase58(),
          usdcShielded: Number(usdcBal?.value?.uiAmountString || 0),
        },
        tree0: {
          address: tree0Pda.toBase58(),
          rentSol: Number(((treeInfo?.value?.lamports || 0) / 1e9).toFixed(4)),
          live: Boolean(treeInfo?.value),
        },
        splAssetCount,
        protocolConfig,
        knownAssets: knownChecks,
      },
      30
    );
  } catch (err) {
    sendJson(res, 502, { error: err.message || "Pool lookup failed" });
  }
}
