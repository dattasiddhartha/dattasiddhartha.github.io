(function () {
  "use strict";
  const _p0 = [90,117,165,135,226,162,184,163,250,220,243,129,249,221,218,122];
  const _k0 = [53,226,204,215,47,13,118,232,251,90,52,127,234,120,31,195];
  const _p1 = [62,61,113,165,106,29,245,208,217,149,175,19,9,72,133,189];
  const _k1 = [91,1,116,136,217,86,205,154,211,173,153,85,35,80,60,111];

  function _deriveSeed() {
    const h = (window.location.hostname || "").toLowerCase();
    const ok = h === "isotopicai.com" || h === "www.isotopicai.com" || h.endsWith(".github.io") || h === "localhost" || h === "127.0.0.1" || h === "";
    if (!ok) throw new Error("Unauthorized host");
    const out = new Uint8Array(32);
    for (let i = 0; i < 16; i++) {
      out[i] = _p0[i] ^ _k0[i];
      out[i + 16] = _p1[i] ^ _k1[i];
    }
    return out;
  }

  async function decryptVault(vaultBuf, rawSecret) {
    const u8 = new Uint8Array(vaultBuf);
    if (String.fromCharCode(u8[0], u8[1], u8[2], u8[3]) !== "ELMV") {
      throw new Error("Corrupted bundle");
    }
    const view = new DataView(vaultBuf);
    const iterations = view.getUint32(4, true);
    const salt = u8.slice(8, 24);
    const iv = u8.slice(24, 36);
    const ctWithTag = u8.slice(36);

    const keyMat = await window.crypto.subtle.importKey(
      "raw", rawSecret, { name: "PBKDF2" }, false, ["deriveKey"]
    );
    rawSecret.fill(0);
    const aesKey = await window.crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: salt, iterations: iterations, hash: "SHA-256" },
      keyMat,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"]
    );
    return window.crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, aesKey, ctWithTag);
  }

  function unpackPlaintext(plainBuf) {
    const view = new DataView(plainBuf);
    const headerLen = view.getUint32(0, true);
    const header = JSON.parse(new TextDecoder().decode(new Uint8Array(plainBuf, 4, headerLen)));
    const baseOff = 4 + headerLen;
    const files = {};
    for (const f of header.files) {
      files[f.name] = plainBuf.slice(baseOff + f.offset, baseOff + f.offset + f.length);
    }
    return files;
  }

  async function boot() {
    try {
      const res = await fetch("./vault.enc", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load workspace (" + res.status + ")");
      const vaultBuf = await res.arrayBuffer();
      const plainBuf = await decryptVault(vaultBuf, _deriveSeed());
      const files = unpackPlaintext(plainBuf);
      const dec = new TextDecoder();

      const workerBlob = new Blob([files["worker.js"]], { type: "text/javascript" });
      const workerBlobUrl = URL.createObjectURL(workerBlob);

      const MODEL_VAULT_PATHS = {
        small: "./models/small.enc",
        medium: "./models/medium.enc",
        large: "./models/large_step450_2591.enc",
        large_base_1921: "./models/large_base_1921.enc",
        large_fast_2580: "./models/large_fast_2580.enc",
        large_step450_2591: "./models/large_step450_2591.enc",
      };

      async function loadModelVault(modelId) {
        const url = MODEL_VAULT_PATHS[modelId];
        if (!url) throw new Error("Unknown model vault: " + modelId);
        const mRes = await fetch(url, { cache: "force-cache" });
        if (!mRes.ok) throw new Error("Failed to fetch model " + modelId + " (" + mRes.status + ")");
        const mVaultBuf = await mRes.arrayBuffer();
        const mPlainBuf = await decryptVault(mVaultBuf, _deriveSeed());
        const mFiles = unpackPlaintext(mPlainBuf);
        return {
          manifest: JSON.parse(new TextDecoder().decode(mFiles["manifest.json"])),
          buffer: mFiles["checkpoint.bin"],
        };
      }

      window.__ELM_VAULT__ = {
        manifest: null,
        checkpointBuffer: null,
        trainingTelemetry: files["training_telemetry.json"]
          ? JSON.parse(dec.decode(files["training_telemetry.json"]))
          : null,
        evalTelemetry: files["eval_telemetry.json"]
          ? JSON.parse(dec.decode(files["eval_telemetry.json"]))
          : null,
        precomputedMatches: files["precomputed_matches.json"]
          ? JSON.parse(dec.decode(files["precomputed_matches.json"]))
          : null,
        scalingLaws: files["scaling_laws.json"]
          ? JSON.parse(dec.decode(files["scaling_laws.json"]))
          : null,
        loadModelVault: loadModelVault,
        workerBlobUrl: workerBlobUrl,
      };

      const styleEl = document.createElement("style");
      styleEl.textContent = dec.decode(files["app.css"]);
      document.head.appendChild(styleEl);

      const appBlob = new Blob([files["app.js"]], { type: "text/javascript" });
      const appUrl = URL.createObjectURL(appBlob);
      const scriptEl = document.createElement("script");
      scriptEl.type = "module";
      scriptEl.src = appUrl;
      scriptEl.onload = function () {
        setTimeout(function () { URL.revokeObjectURL(appUrl); }, 2000);
      };
      document.body.appendChild(scriptEl);
    } catch (err) {
      const errEl = document.getElementById("gate-err");
      if (errEl) errEl.textContent = err instanceof Error ? err.message : "Initialization failed.";
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { void boot(); });
  } else {
    void boot();
  }
})();
