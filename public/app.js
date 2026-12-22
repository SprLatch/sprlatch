(function () {
  const C = window.SprLatchCrypto;
  const $ = (id) => document.getElementById(id);
  const state = {
    wallet: null,
    provider: null,
    activeClaim: null,
    incomingClaim: null,
    derivedId: null,
    lastBackupJson: null,
  };

  function setStatus(id, msg, kind = "") {
    const el = $(id);
    if (!el) return;
    el.textContent = msg;
    el.className = "status-line" + (kind ? ` ${kind}` : "");
  }

  function switchTab(name) {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === `tab-${name}`));
  }

  document.querySelectorAll(".tab-btn").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
  document.querySelectorAll("[data-goto]").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.goto)));

  function getWalletProvider() {
    if (window.phantom?.solana?.isPhantom) return window.phantom.solana;
    if (window.solflare?.isSolflare) return window.solflare;
    if (window.backpack?.solana) return window.backpack.solana;
    if (window.solana) return window.solana;
    return null;
  }

  async function connectWallet() {
    const p = getWalletProvider();
    if (!p) {
      alert("Install Phantom, Solflare, or Backpack wallet extension first.");
      return null;
    }
    const resp = await p.connect();
    const pk = resp.publicKey?.toBase58?.() || p.publicKey?.toBase58?.();
    if (!pk) throw new Error("No public key returned");
    state.provider = p;
    state.wallet = pk;
    $("walletBtn").textContent = pk.slice(0, 4) + "…" + pk.slice(-4);
    $("walletBtn").title = pk;
    return pk;
  }

  $("walletBtn").addEventListener("click", () => {
    connectWallet().catch((e) => setStatus("claimStatus", e.message, "err"));
  });

  async function loadPool() {
    try {
      const data = await fetch("/api/pool").then((r) => r.json());
      if (data.error) throw new Error(data.error);
      $("statSol").textContent = Number(data.tvl.solShielded).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " SOL";
      $("statUsdc").textContent = "$" + Number(data.tvl.usdcShielded).toLocaleString("en-US", { maximumFractionDigits: 0 });
      $("statSpl").textContent = data.splAssetCount != null ? String(data.splAssetCount) : "—";
      $("statSlot").textContent = data.slot ? Number(data.slot).toLocaleString("en-US") : "—";

      const rows = (data.knownAssets || [])
        .map(
          (a) =>
            `<tr><td><strong>${a.symbol}</strong></td><td>${
              a.registered ? '<span class="badge badge-accent">ACTIVE</span>' : '<span class="badge">NONE</span>'
            }</td><td><code>${a.vaultPda.slice(0, 6)}…${a.vaultPda.slice(-4)}</code></td><td>${a.balance}</td></tr>`
        )
        .join("");
      $("knownAssetsTable").innerHTML = `<table><thead><tr><th>Asset</th><th>Status</th><th>Vault PDA</th><th>Shielded Bal</th></tr></thead><tbody>${rows}</tbody></table>`;
    } catch (e) {
      $("knownAssetsTable").innerHTML = `<p class="status-line err">Pool load failed: ${e.message}</p>`;
    }
  }

  // Incoming #claim=... link handler
  async function checkIncomingClaim() {
    if (!location.hash.startsWith("#claim=")) return;
    try {
      const parsed = C.parseClaimFragment(location.hash);
      if (!parsed) return;
      state.incomingClaim = parsed;
      $("incomingClaimBox").classList.remove("hidden");
      $("incAddr").textContent = parsed.address;
      $("incMemo").textContent = parsed.memo || "—";
      await refreshIncomingBal();
    } catch (e) {
      setStatus("incStatus", `Invalid claim link: ${e.message}`, "err");
    }
  }

  async function refreshIncomingBal() {
    if (!state.incomingClaim) return;
    const r = await fetch(`/api/tx?op=balance&address=${encodeURIComponent(state.incomingClaim.address)}`).then((x) => x.json());
    state.incomingClaim.lamports = r.lamports || 0;
    $("incBal").textContent = `${r.sol || 0} SOL`;
  }

  $("incUseConnected").addEventListener("click", async () => {
    try {
      const pk = state.wallet || (await connectWallet());
      if (pk) $("incDest").value = pk;
    } catch (e) {
      setStatus("incStatus", e.message, "err");
    }
  });

  $("incSweepBtn").addEventListener("click", async () => {
    try {
      if (!state.incomingClaim) return;
      const dest = $("incDest").value.trim();
      if (!C.isValidPubkey(dest)) throw new Error("Enter a valid Solana destination wallet");
      setStatus("incStatus", "Checking live balance & blockhash…");
      await refreshIncomingBal();
      const bh = await fetch("/api/tx?op=blockhash").then((x) => x.json());
      if (!bh.blockhash) throw new Error(bh.error || "Failed to fetch blockhash");
      const built = C.buildSweepTx({
        keypair: state.incomingClaim.keypair,
        destination: dest,
        lamports: state.incomingClaim.lamports,
        recentBlockhash: bh.blockhash,
      });
      setStatus("incStatus", "Broadcasting sweep transaction…");
      const send = await fetch("/api/tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tx: built.base64 }),
      }).then((x) => x.json());
      if (send.error) throw new Error(send.error);
      setStatus("incStatus", `Swept ${(built.sentLamports / 1e9).toFixed(6)} SOL — sig: ${send.signature}`, "ok");
      await refreshIncomingBal();
    } catch (e) {
      setStatus("incStatus", e.message, "err");
    }
  });

  // Create claim link
  $("createClaimBtn").addEventListener("click", () => {
    const memo = $("claimMemo").value.trim();
    const claim = C.generateClaimLink({ baseUrl: location.origin, memo });
    state.activeClaim = claim;
    $("claimEmpty").classList.add("hidden");
    $("claimResult").classList.remove("hidden");
    $("claimAddr").textContent = claim.address;
    $("claimUrl").value = claim.url;
    $("claimBal").textContent = "0 SOL";
    $("claimStateBadge").textContent = "UNFUNDED";
    $("claimQr").innerHTML = C.renderQrSvg(claim.address, 4, 2);
    setStatus("claimStatus", "Ready. Fund the address above, then share the Claim URL ONLY with the receiver.");
  });

  async function refreshActiveClaim() {
    if (!state.activeClaim) return;
    const r = await fetch(`/api/tx?op=balance&address=${encodeURIComponent(state.activeClaim.address)}`).then((x) => x.json());
    $("claimBal").textContent = `${r.sol || 0} SOL`;
    $("claimStateBadge").textContent = (r.lamports || 0) > 5000 ? "FUNDED" : "UNFUNDED";
  }

  $("refreshClaimBtn").addEventListener("click", () => refreshActiveClaim().catch((e) => setStatus("claimStatus", e.message, "err")));
  $("copyClaimUrl").addEventListener("click", async () => {
    if (!state.activeClaim) return;
    await navigator.clipboard.writeText(state.activeClaim.url);
    setStatus("claimStatus", "Claim URL copied. Treat it like cash!", "ok");
  });
  $("copyClaimAddr").addEventListener("click", async () => {
    if (!state.activeClaim) return;
    await navigator.clipboard.writeText(state.activeClaim.address);
    setStatus("claimStatus", "Deposit address copied.", "ok");
  });
  $("fundClaimBtn").addEventListener("click", async () => {
    try {
      if (!state.activeClaim) return;
      const pk = state.wallet || (await connectWallet());
      if (!pk) return;
      const sol = Number($("claimAmount").value || 0);
      if (!sol || sol < 0.001) throw new Error("Enter at least 0.001 SOL");
      const bh = await fetch("/api/tx?op=blockhash").then((x) => x.json());
      if (!bh.blockhash) throw new Error(bh.error || "Blockhash unavailable");
      const tx = C.buildFundTx({
        from: pk,
        to: state.activeClaim.address,
        lamports: Math.round(sol * 1e9),
        recentBlockhash: bh.blockhash,
      });
      setStatus("claimStatus", "Approve funding transaction in wallet…");
      const signed = await state.provider.signTransaction(tx);
      const send = await fetch("/api/tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tx: C.toBase64(signed.serialize()) }),
      }).then((x) => x.json());
      if (send.error) throw new Error(send.error);
      setStatus("claimStatus", `Funded ${sol} SOL — sig: ${send.signature}`, "ok");
      setTimeout(() => refreshActiveClaim().catch(() => {}), 2000);
    } catch (e) {
      setStatus("claimStatus", e.message, "err");
    }
  });

  // Wallet Leak Audit
  $("auditUseConnected").addEventListener("click", async () => {
    try {
      const pk = state.wallet || (await connectWallet());
      if (pk) $("auditInput").value = pk;
    } catch (e) {
      setStatus("auditError", e.message, "err");
    }
  });
  $("runAuditBtn").addEventListener("click", async () => {
    try {
      const addr = $("auditInput").value.trim();
      if (!C.isValidPubkey(addr)) throw new Error("Enter a valid Solana wallet address");
      setStatus("auditError", "Scanning mainnet transactions & User Registry…");
      const data = await fetch(`/api/audit?address=${encodeURIComponent(addr)}`).then((r) => r.json());
      if (data.error) throw new Error(data.error);
      setStatus("auditError", "");
      $("auditResult").classList.remove("hidden");
      $("auditScore").textContent = data.score;
      $("auditGrade").textContent = `Grade ${data.grade}`;
      $("auditSol").textContent = `${data.solBalance} SOL`;
      $("auditTxs").textContent = `${data.sampledTxs} / ${data.recentSigCount}`;
      $("auditToks").textContent = String(data.publicTokenCount);
      $("auditReg").textContent = data.registered ? "ACTIVE" : "NOT REGISTERED";
      $("auditFindings").innerHTML = data.findings
        .map((f) => `<div class="finding ${f.severity}"><strong>${f.title}</strong><p>${f.detail}</p><span>→ ${f.action}</span></div>`)
        .join("");
    } catch (e) {
      setStatus("auditError", e.message, "err");
    }
  });

  // Pool & Nullifier Checker
  document.querySelectorAll(".chip").forEach((ch) =>
    ch.addEventListener("click", () => {
      $("lookupType").value = ch.dataset.type;
      $("lookupValue").value = ch.dataset.q;
      $("lookupBtn").click();
    })
  );
  $("lookupBtn").addEventListener("click", async () => {
    const type = $("lookupType").value;
    const q = $("lookupValue").value.trim();
    $("lookupOut").textContent = "Querying Solana mainnet…";
    try {
      const data = await fetch(`/api/lookup?type=${encodeURIComponent(type)}&q=${encodeURIComponent(q)}`).then((r) => r.json());
      $("lookupOut").textContent = JSON.stringify(data, null, 2);
    } catch (e) {
      $("lookupOut").textContent = `Error: ${e.message}`;
    }
  });

  // 1-Sign Shielded Identity & Encrypted Backup
  $("deriveIdBtn").addEventListener("click", async () => {
    try {
      const pk = state.wallet || (await connectWallet());
      if (!pk) return;
      const msg = new TextEncoder().encode(`SprLatch Identity v1\nDomain: ${location.host}\nWallet: ${pk}\nNever share this signature.`);
      setStatus("idStatus", "Sign the derivation message in your wallet…");
      const signed = await state.provider.signMessage(msg, "utf8");
      const sigBytes = signed.signature || signed;
      const id = C.deriveShieldedIdentity(sigBytes, pk);
      state.derivedId = id;
      $("idDetails").classList.remove("hidden");
      $("idPda").textContent = id.recordPda;
      $("idNullPk").textContent = id.nullifierPubkeyHex;
      $("idViewPk").textContent = id.viewingPubkeyHex;
      $("idFp").textContent = id.fingerprint;
      $("registerIdBtn").disabled = false;
      $("exportBackupBtn").disabled = false;
      setStatus("idStatus", "Identity derived locally. No keys left your browser.", "ok");
    } catch (e) {
      setStatus("idStatus", e.message, "err");
    }
  });

  $("registerIdBtn").addEventListener("click", async () => {
    try {
      if (!state.derivedId || !state.provider) return;
      const bh = await fetch("/api/tx?op=blockhash").then((x) => x.json());
      if (!bh.blockhash) throw new Error(bh.error || "Blockhash unavailable");
      const tx = C.buildRegisterTx({
        owner: state.derivedId.owner,
        nullifierPubkey: state.derivedId.nullifierPubkey,
        viewingPubkey33: state.derivedId.viewingPubkey33,
        recentBlockhash: bh.blockhash,
      });
      setStatus("idStatus", "Confirm User Registry registration in wallet…");
      const signed = await state.provider.signTransaction(tx);
      const send = await fetch("/api/tx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tx: C.toBase64(signed.serialize()) }),
      }).then((x) => x.json());
      if (send.error) throw new Error(send.error);
      setStatus("idStatus", `Registered on-chain! sig: ${send.signature}`, "ok");
    } catch (e) {
      setStatus("idStatus", e.message, "err");
    }
  });

  $("exportBackupBtn").addEventListener("click", async () => {
    try {
      if (!state.derivedId) return;
      const pass = $("backupPass").value;
      if (pass.length < 8) throw new Error("Passphrase must be at least 8 characters");
      const env = await C.encryptBackupJson(
        {
          owner: state.derivedId.owner,
          recordPda: state.derivedId.recordPda,
          nullifierSecretHex: state.derivedId.nullifierSecretHex,
          viewingSecretHex: state.derivedId.viewingSecretHex,
          fingerprint: state.derivedId.fingerprint,
        },
        pass
      );
      const jsonStr = JSON.stringify(env, null, 2);
      state.lastBackupJson = jsonStr;
      const blob = new Blob([jsonStr], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `sprlatch-backup-${state.derivedId.fingerprint}.json`;
      a.click();
      $("backupQr").innerHTML = C.renderQrSvg(JSON.stringify(env), 3, 2);
      $("backupQrWrap").classList.remove("hidden");
      setStatus("idStatus", "Encrypted backup downloaded + QR generated.", "ok");
    } catch (e) {
      setStatus("idStatus", e.message, "err");
    }
  });

  $("decryptBackupBtn").addEventListener("click", async () => {
    try {
      const pass = $("backupPass").value;
      let raw = state.lastBackupJson;
      const file = $("importBackupFile").files?.[0];
      if (file) raw = await file.text();
      if (!raw) throw new Error("Select a backup JSON file or export one first");
      const data = await C.decryptBackupJson(JSON.parse(raw), pass);
      $("backupOut").classList.remove("hidden");
      $("backupOut").textContent = JSON.stringify(data, null, 2);
    } catch (e) {
      $("backupOut").classList.remove("hidden");
      $("backupOut").textContent = `Decrypt failed: ${e.message}`;
    }
  });

  // BYO-Helius local key
  const savedKey = localStorage.getItem("sprlatch_helius_key");
  if (savedKey) {
    $("heliusKeyInput").value = savedKey;
    setStatus("byokStatus", "Saved key loaded from browser localStorage.", "ok");
  }
  $("saveKeyBtn").addEventListener("click", () => {
    const k = $("heliusKeyInput").value.trim();
    if (!k) return setStatus("byokStatus", "Enter a Helius API key first", "err");
    localStorage.setItem("sprlatch_helius_key", k);
    setStatus("byokStatus", "Saved locally in browser localStorage (never sent to SprLatch servers).", "ok");
  });
  $("clearKeyBtn").addEventListener("click", () => {
    localStorage.removeItem("sprlatch_helius_key");
    $("heliusKeyInput").value = "";
    setStatus("byokStatus", "Cleared local Helius key.");
  });

  loadPool();
  checkIncomingClaim();
})();
