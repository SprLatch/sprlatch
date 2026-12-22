import { Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { x25519 } from "@noble/curves/ed25519";
import { sha256 } from "@noble/hashes/sha256";
import bs58 from "bs58";
import qrcode from "qrcode-generator";

const USER_REGISTRY_PROGRAM_ID = new PublicKey("regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ");
const USER_RECORD_SEED = new TextEncoder().encode("zolana/registry/v0");

function toB64Url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromB64Url(str) {
  const clean = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const pad = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toBase64(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function concatBytes(...arrs) {
  const len = arrs.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(len);
  let off = 0;
  for (const a of arrs) {
    out.set(a, off);
    off += a.length;
  }
  return out;
}

function generateClaimLink({ baseUrl, memo = "" }) {
  const seed = crypto.getRandomValues(new Uint8Array(32));
  const kp = Keypair.fromSeed(seed);
  const payload = { v: 1, s: toB64Url(seed) };
  if (memo && memo.trim()) payload.m = memo.trim().slice(0, 64);
  const encoded = toB64Url(new TextEncoder().encode(JSON.stringify(payload)));
  return {
    address: kp.publicKey.toBase58(),
    memo: payload.m || "",
    url: `${baseUrl.replace(/\/+$/, "")}/#claim=${encoded}`,
    fragment: `#claim=${encoded}`,
  };
}

function parseClaimFragment(hash) {
  const m = String(hash || "").match(/#claim=([A-Za-z0-9\-_]+)/);
  if (!m) return null;
  const json = new TextDecoder().decode(fromB64Url(m[1]));
  const parsed = JSON.parse(json);
  if (parsed?.v !== 1 || typeof parsed.s !== "string") throw new Error("Invalid claim link payload");
  const seed = fromB64Url(parsed.s);
  if (seed.length !== 32) throw new Error("Invalid claim seed length");
  const kp = Keypair.fromSeed(seed);
  return {
    seed,
    keypair: kp,
    address: kp.publicKey.toBase58(),
    memo: typeof parsed.m === "string" ? parsed.m : "",
  };
}

function buildSweepTx({ keypair, destination, lamports, recentBlockhash }) {
  const feeLamports = 5000;
  const sendLamports = Math.floor(lamports) - feeLamports;
  if (sendLamports <= 0) throw new Error("Balance too low to cover 0.000005 SOL network fee");
  const tx = new Transaction({
    recentBlockhash,
    feePayer: keypair.publicKey,
  });
  tx.add(
    SystemProgram.transfer({
      fromPubkey: keypair.publicKey,
      toPubkey: new PublicKey(destination),
      lamports: sendLamports,
    })
  );
  tx.sign(keypair);
  return {
    base64: toBase64(tx.serialize()),
    sentLamports: sendLamports,
    feeLamports,
  };
}

function buildFundTx({ from, to, lamports, recentBlockhash }) {
  const tx = new Transaction({
    recentBlockhash,
    feePayer: new PublicKey(from),
  });
  tx.add(
    SystemProgram.transfer({
      fromPubkey: new PublicKey(from),
      toPubkey: new PublicKey(to),
      lamports: Math.floor(lamports),
    })
  );
  return tx;
}

function deriveShieldedIdentity(signatureBytes, ownerPubkeyStr) {
  const sig = new Uint8Array(signatureBytes);
  const nullifierSecret = sha256(concatBytes(new TextEncoder().encode("sprlatch/nullifier/v1:"), sig));
  const viewingSecret = sha256(concatBytes(new TextEncoder().encode("sprlatch/viewing/v1:"), sig));
  const nullifierPubkey = sha256(concatBytes(new TextEncoder().encode("sprlatch/nullifier-pk/v1:"), nullifierSecret));
  const x25519Pub = x25519.getPublicKey(viewingSecret);
  // 33-byte compressed viewing key format matching Zolana UserRegistry (0x01 X25519 tag + 32B key)
  const viewingPubkey33 = concatBytes(new Uint8Array([1]), x25519Pub);
  const ownerPk = new PublicKey(ownerPubkeyStr);
  const [recordPda] = PublicKey.findProgramAddressSync([USER_RECORD_SEED, ownerPk.toBytes()], USER_REGISTRY_PROGRAM_ID);
  return {
    owner: ownerPubkeyStr,
    recordPda: recordPda.toBase58(),
    nullifierSecretHex: toHex(nullifierSecret),
    viewingSecretHex: toHex(viewingSecret),
    nullifierPubkey,
    nullifierPubkeyHex: toHex(nullifierPubkey),
    viewingPubkey33,
    viewingPubkeyHex: toHex(viewingPubkey33),
    fingerprint: toHex(sha256(concatBytes(nullifierPubkey, viewingPubkey33))).slice(0, 16),
  };
}

function buildRegisterTx({ owner, nullifierPubkey, viewingPubkey33, recentBlockhash }) {
  const ownerPk = new PublicKey(owner);
  const [recordPda] = PublicKey.findProgramAddressSync([USER_RECORD_SEED, ownerPk.toBytes()], USER_REGISTRY_PROGRAM_ID);
  const data = new Uint8Array(66);
  data[0] = 0; // REGISTER discriminator
  data.set(nullifierPubkey, 1);
  data.set(viewingPubkey33, 33);
  const tx = new Transaction({ recentBlockhash, feePayer: ownerPk });
  tx.add(
    new TransactionInstruction({
      programId: USER_REGISTRY_PROGRAM_ID,
      keys: [
        { pubkey: ownerPk, isSigner: true, isWritable: true },
        { pubkey: ownerPk, isSigner: true, isWritable: false },
        { pubkey: recordPda, isSigner: false, isWritable: true },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data,
    })
  );
  return tx;
}

async function encryptBackupJson(obj, passphrase) {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const keyMat = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" },
    keyMat,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(obj)));
  return {
    format: "sprlatch-backup-v1",
    cipher: "AES-256-GCM",
    kdf: "PBKDF2-SHA256-250000",
    salt: toB64Url(salt),
    iv: toB64Url(iv),
    ciphertext: toB64Url(new Uint8Array(ct)),
    createdAt: new Date().toISOString(),
  };
}

async function decryptBackupJson(envelope, passphrase) {
  if (envelope?.format !== "sprlatch-backup-v1") throw new Error("Unsupported backup format");
  const enc = new TextEncoder();
  const salt = fromB64Url(envelope.salt);
  const iv = fromB64Url(envelope.iv);
  const ct = fromB64Url(envelope.ciphertext);
  const keyMat = await crypto.subtle.importKey("raw", enc.encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" },
    keyMat,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
  return JSON.parse(new TextDecoder().decode(pt));
}

function renderQrSvg(text, cellSize = 4, margin = 2) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize, margin, scalable: true });
}

function isValidPubkey(s) {
  try {
    if (typeof s !== "string" || s.length < 32 || s.length > 44) return false;
    const b = bs58.decode(s);
    return b.length === 32 && new PublicKey(b).toBase58() === s;
  } catch {
    return false;
  }
}

window.SprLatchCrypto = {
  generateClaimLink,
  parseClaimFragment,
  buildSweepTx,
  buildFundTx,
  deriveShieldedIdentity,
  buildRegisterTx,
  encryptBackupJson,
  decryptBackupJson,
  renderQrSvg,
  isValidPubkey,
  toBase64,
};
