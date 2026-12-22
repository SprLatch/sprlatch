import test from "node:test";
import assert from "node:assert/strict";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  SHIELDED_POOL_PROGRAM_ID,
  USER_REGISTRY_PROGRAM_ID,
  SOL_INTERFACE,
  USDC_MINT,
  deriveProtocolConfig,
  deriveTreeAddress,
  deriveSplAssetCounter,
  deriveSplAssetRegistry,
  deriveSplAssetVault,
  deriveNullifierPda,
  deriveUserRecordPda,
  decodeSplAssetCounter,
  decodeSplAssetRegistry,
  decodeUserRecord,
  buildRegisterUserInstruction,
  isValidPubkey,
} from "../lib/spr.js";

test("SPR mainnet PDAs match @heliuslabs/spr byte-for-byte", () => {
  assert.equal(SHIELDED_POOL_PROGRAM_ID.toBase58(), "ring1GaLCuJnkUMVkX2JeZLTTX17wKsV4fZmPVzXANW");
  assert.equal(USER_REGISTRY_PROGRAM_ID.toBase58(), "regy3WAeRXMYuMYxr5iK3Bf9Arr3PcxGxyzAddbiqDQ");
  assert.equal(SOL_INTERFACE.toBase58(), "CiNmas621VuyofiDSrEPfTXHKrdZuB6jMKECyNiMpLXE");
  assert.equal(deriveProtocolConfig().toBase58(), "EienwBSpsbAetT3RAAMzVA9rB5RHgCF7yTH7FFST6AK5");
  assert.equal(deriveTreeAddress(0).toBase58(), "777pvSGe5LaBd9nCczvE2FXEauiwtfGJ5XRpjKyniGor");
  assert.equal(deriveSplAssetCounter().toBase58(), "5Nr5ghJqrQwXZqsQvLTSL23kMsH3kQp2JsUUtiN1DF17");
  assert.equal(deriveSplAssetRegistry(USDC_MINT).toBase58(), "J85i28ZES8pHqDa21YsmLSbUh2FR56c9WW5GCfQXUeHB");
  assert.equal(deriveSplAssetVault(USDC_MINT).toBase58(), "H4RD4XSWp8TLmrNYCLmV74a5ixude5s9gGqpCFjXkBLQ");
});

test("decodeSplAssetCounter decodes live mainnet format", () => {
  const raw = Buffer.from("0600000000000000c203000000000000", "hex");
  assert.deepEqual(decodeSplAssetCounter(raw), { nextId: 962 });
});

test("decodeSplAssetRegistry decodes 48B account", () => {
  const buf = Buffer.alloc(48);
  buf[0] = 7;
  USDC_MINT.toBuffer().copy(buf, 8);
  buf.writeBigUInt64LE(42n, 40);
  const out = decodeSplAssetRegistry(buf);
  assert.equal(out.mint, USDC_MINT.toBase58());
  assert.equal(out.assetId, 42);
});

test("decodeUserRecord decodes 100B account", () => {
  const kp = Keypair.generate();
  const buf = Buffer.alloc(100);
  buf[0] = 1;
  kp.publicKey.toBuffer().copy(buf, 1);
  buf[33] = 254;
  buf.fill(0xaa, 34, 66);
  buf.fill(0xbb, 66, 99);
  buf[99] = 1;
  const r = decodeUserRecord(buf);
  assert.equal(r.owner, kp.publicKey.toBase58());
  assert.equal(r.bump, 254);
  assert.equal(r.nullifierPublicKeyHex, "aa".repeat(32));
  assert.equal(r.viewingPublicKeyHex, "bb".repeat(33));
  assert.equal(r.mergeEncryption, 1);
});

test("deriveNullifierPda validates 32-byte hex", () => {
  const tree = deriveTreeAddress(0);
  const pda = deriveNullifierPda(tree, "00".repeat(32));
  assert.ok(pda instanceof PublicKey);
  assert.throws(() => deriveNullifierPda(tree, "1234"), /32 bytes/);
});

test("buildRegisterUserInstruction produces 66B REGISTER payload", () => {
  const kp = Keypair.generate();
  const ix = buildRegisterUserInstruction({
    owner: kp.publicKey,
    nullifierPublicKey: Buffer.alloc(32, 1),
    viewingPublicKey: Buffer.alloc(33, 2),
  });
  assert.equal(ix.programId.toBase58(), USER_REGISTRY_PROGRAM_ID.toBase58());
  assert.equal(ix.data.length, 66);
  assert.equal(ix.data[0], 0);
  assert.equal(ix.keys[2].pubkey.toBase58(), deriveUserRecordPda(kp.publicKey)[0].toBase58());
});

test("isValidPubkey rejects garbage and accepts real keys", () => {
  assert.equal(isValidPubkey(USDC_MINT.toBase58()), true);
  assert.equal(isValidPubkey("not-a-pubkey"), false);
  assert.equal(isValidPubkey(""), false);
});
