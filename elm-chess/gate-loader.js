(function () {
  "use strict";
  const _p0 = [72,190,239,61,59,38,113,220,25,164,116,155,177,41,71,135];
  const _k0 = [250,152,225,1,203,66,238,182,85,227,231,101,56,187,226,144];
  const _p1 = [42,193,187,113,7,200,103,72,47,13,212,104,251,133,249,185];
  const _k1 = [179,52,246,88,162,116,230,72,107,156,87,85,244,218,166,38];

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
