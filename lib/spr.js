import { PublicKey, TransactionInstruction, SystemProgram } from "@solana/web3.js";
import bs58 from "bs58";

export const SHIELDED_POOL_PROGRAM_ID = new PublicKey("ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW");
export const USER_REGISTRY_PROGRAM_ID = new PublicKey("regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ");
export const SOL_INTERFACE = new PublicKey(
  Uint8Array.from([
    174, 9, 251, 185, 56, 68, 80, 105, 187, 159, 161, 65, 25, 120, 15, 51, 227, 171, 191, 213, 18,
    39, 39, 20, 57, 237, 147, 228, 185, 57, 125, 253,
  ])
);
export const USDC_MINT = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
export const WSOL_MINT = new PublicKey("So11111111111111111111111111111111111111112");
export const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
export const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

const USER_RECORD_SEED = Buffer.from("zolana/registry/v0", "utf8");
const USER_RECORD_SIZE = 100;

export function deriveProtocolConfig() {
  return PublicKey.findProgramAddressSync([Buffer.from("protocol_config")], SHIELDED_POOL_PROGRAM_ID)[0];
}

export function deriveTreeAddress(treeId = 0) {
  const seed = Buffer.alloc(2);
  seed.writeUInt16LE(treeId, 0);
  return PublicKey.findProgramAddressSync([Buffer.from("tree"), seed], SHIELDED_POOL_PROGRAM_ID)[0];
}

export function deriveSplAssetCounter() {
  return PublicKey.findProgramAddressSync([Buffer.from("spl_asset_counter")], SHIELDED_POOL_PROGRAM_ID)[0];
}

export function deriveSplAssetRegistry(mint) {
  const m = mint instanceof PublicKey ? mint : new PublicKey(mint);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("spl_asset_registry"), m.toBuffer()],
    SHIELDED_POOL_PROGRAM_ID
  )[0];
}

export function deriveSplAssetVault(mint) {
  const m = mint instanceof PublicKey ? mint : new PublicKey(mint);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("spl_asset_vault"), m.toBuffer()],
    SHIELDED_POOL_PROGRAM_ID
  )[0];
}

export function deriveNullifierPda(tree, nullifierHex) {
  const clean = String(nullifierHex || "").trim().replace(/^0x/i, "");
  if (!/^[0-9a-fA-F]{64}$/.test(clean)) {
    throw new Error("Nullifier must be exactly 32 bytes (64 hex chars)");
  }
  const t = tree instanceof PublicKey ? tree : new PublicKey(tree);
  return PublicKey.findProgramAddressSync(
    [Buffer.from("nullifier"), t.toBuffer(), Buffer.from(clean, "hex")],
    SHIELDED_POOL_PROGRAM_ID
  )[0];
}

export function deriveUserRecordPda(owner) {
  const pk = owner instanceof PublicKey ? owner : new PublicKey(owner);
  return PublicKey.findProgramAddressSync([USER_RECORD_SEED, pk.toBuffer()], USER_REGISTRY_PROGRAM_ID);
}

export function decodeSplAssetCounter(data) {
  const buf = Buffer.from(data);
  if (buf.length !== 16 || buf[0] !== 6) throw new Error("Invalid splAssetCounter account");
  return { nextId: Number(buf.readBigUInt64LE(8)) };
}

export function decodeSplAssetRegistry(data) {
  const buf = Buffer.from(data);
  if (buf.length !== 48) throw new Error("Invalid splAssetRegistry account");
  return {
    discriminator: buf[0],
    mint: new PublicKey(buf.subarray(8, 40)).toBase58(),
    assetId: Number(buf.readBigUInt64LE(40)),
  };
}

export function decodeProtocolConfig(data) {
  const buf = Buffer.from(data);
  if (buf.length < 166) throw new Error(`Invalid protocolConfig length: ${buf.length}`);
  return {
    discriminator: buf[0],
    authority: new PublicKey(buf.subarray(1, 33)).toBase58(),
    treeCreationAuthority: new PublicKey(buf.subarray(33, 65)).toBase58(),
    foresterAuthority: new PublicKey(buf.subarray(65, 97)).toBase58(),
    ringCreationAuthority: new PublicKey(buf.subarray(97, 129)).toBase58(),
    feeAuthority: new PublicKey(buf.subarray(129, 161)).toBase58(),
    treeCreationIsPermissionless: buf[161] !== 0,
    ringActivationIsPermissionless: buf[162] !== 0,
    splInterfaceCreationIsPermissionless: buf[163] !== 0,
    sizeBytes: buf.length,
  };
}

export function decodeUserRecord(data) {
  const buf = Buffer.from(data);
  if (buf.length !== USER_RECORD_SIZE || buf[0] !== 1) {
    throw new Error("Invalid UserRecord account");
  }
  return {
    version: buf[0],
    owner: new PublicKey(buf.subarray(1, 33)).toBase58(),
    bump: buf[33],
    nullifierPublicKeyHex: buf.subarray(34, 66).toString("hex"),
    viewingPublicKeyHex: buf.subarray(66, 99).toString("hex"),
    mergeEncryption: buf[99],
  };
}

export function buildRegisterUserInstruction({ owner, payer, nullifierPublicKey, viewingPublicKey }) {
  const ownerPk = owner instanceof PublicKey ? owner : new PublicKey(owner);
  const payerPk = payer ? (payer instanceof PublicKey ? payer : new PublicKey(payer)) : ownerPk;
  const nKey = Buffer.from(nullifierPublicKey);
  const vKey = Buffer.from(viewingPublicKey);
  if (nKey.length !== 32) throw new Error("nullifierPublicKey must be 32 bytes");
  if (vKey.length !== 33) throw new Error("viewingPublicKey must be 33 bytes");
  const [recordPda] = deriveUserRecordPda(ownerPk);
  const data = Buffer.alloc(66);
  data[0] = 0; // REGISTER discriminator
  nKey.copy(data, 1);
  vKey.copy(data, 33);
  return new TransactionInstruction({
    programId: USER_REGISTRY_PROGRAM_ID,
    keys: [
      { pubkey: payerPk, isSigner: true, isWritable: true },
      { pubkey: ownerPk, isSigner: true, isWritable: false },
      { pubkey: recordPda, isSigner: false, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data,
  });
}

export function isValidPubkey(s) {
  try {
    if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
    const bytes = bs58.decode(s);
    return bytes.length === 32 && new PublicKey(bytes).toBase58() === s;
  } catch {
    return false;
  }
}

export const KNOWN_MINTS = [
  { symbol: "USDC", mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  { symbol: "USDT", mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", decimals: 6 },
  { symbol: "WSOL", mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  { symbol: "JupSOL", mint: "jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v", decimals: 9 },
  { symbol: "JLP", mint: "27G8MtK7VtTcCHkpASjSDdkWWYfoqT6ggEuKidVJidD4", decimals: 6 },
];
