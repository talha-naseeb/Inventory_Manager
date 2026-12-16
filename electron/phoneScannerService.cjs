"use strict";

const http = require("node:http");
const os = require("node:os");
const crypto = require("node:crypto");

let server = null;
let sessionToken = null;
let activePort = null;
let onScanCallback = null;

function getLanIp() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const isV4 = net.family === "IPv4" || net.family === 4;
      if (isV4 && !net.internal) {
        return net.address;
      }
    }
  }
  return "127.0.0.1";
}

function renderMobileHtml(token) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
  <title>POS Phone Scanner</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; min-height: 100vh; display: flex; flex-direction: column; padding: 16px; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 18px; padding: 16px; margin-bottom: 14px; }
    h1 { font-size: 18px; margin: 0 0 4px; display: flex; align-items: center; gap: 8px; }
    .sub { font-size: 12px; color: #94a3b8; margin: 0 0 12px; }
    .dot { width: 9px; height: 9px; border-radius: 99px; background: #10b981; display: inline-block; }
    label { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #94a3b8; margin-bottom: 6px; }
    input[type=text], input[type=number] { width: 100%; background: #0f172a; border: 1px solid #334155; color: #fff; border-radius: 12px; padding: 12px 14px; font-size: 16px; font-weight: 600; }
    input:focus { outline: 2px solid #f59e0b; border-color: transparent; }
    .row { display: flex; gap: 10px; align-items: flex-end; margin-top: 10px; }
    .qty-wrap { width: 110px; }
    button { border: 0; border-radius: 12px; padding: 13px 16px; font-size: 15px; font-weight: 700; cursor: pointer; }
    .btn-primary { background: #f59e0b; color: #0f172a; flex: 1; }
    .btn-cam { background: #2563eb; color: #fff; width: 100%; margin-top: 8px; }
    .btn-cam.stop { background: #e11d48; }
    video { width: 100%; border-radius: 12px; background: #000; display: none; margin-top: 10px; max-height: 240px; object-fit: cover; }
    .status { font-size: 13px; font-weight: 600; padding: 10px 12px; border-radius: 10px; display: none; margin-top: 10px; }
    .status.ok { display: block; background: rgba(16,185,129,0.16); color: #34d399; border: 1px solid rgba(16,185,129,0.35); }
    .status.err { display: block; background: rgba(244,63,94,0.16); color: #fda4af; border: 1px solid rgba(244,63,94,0.35); }
    .log { font-size: 12px; color: #cbd5e1; list-style: none; padding: 0; margin: 8px 0 0; }
    .log li { padding: 7px 0; border-bottom: 1px solid #334155; display: flex; justify-content: space-between; }
    .hint { font-size: 11px; color: #64748b; margin-top: 8px; line-height: 1.4; }
  </style>
</head>
<body>
  <div class="card">
    <h1><span class="dot"></span> POS Phone Scanner</h1>
    <p class="sub">Connected to Shop POS over Wi-Fi</p>

    <label for="sku">Barcode / SKU</label>
    <input id="sku" type="text" placeholder="Scan or type SKU (e.g. GUL-001)" autocomplete="off" autocapitalize="characters" />

    <div class="row">
      <div class="qty-wrap">
        <label for="qty">Quantity</label>
        <input id="qty" type="number" min="1" max="999" value="1" />
      </div>
      <button id="sendBtn" class="btn-primary" type="button">Send to POS</button>
    </div>

    <button id="camBtn" class="btn-cam" type="button">Start Live Camera Scan</button>
    <video id="video" playsinline muted></video>
    <div id="status" class="status"></div>
    <p class="hint">Tip: If your mobile browser blocks live camera on local HTTP, use your phone's built-in QR/barcode keyboard or type/paste SKU above and tap Send.</p>
  </div>

  <div class="card">
    <label>Recent Scans</label>
    <ul id="log" class="log"><li style="color:#64748b">No items scanned yet</li></ul>
  </div>

  <script>
    const TOKEN = ${JSON.stringify(token)};
    const skuEl = document.getElementById("sku");
    const qtyEl = document.getElementById("qty");
    const sendBtn = document.getElementById("sendBtn");
    const camBtn = document.getElementById("camBtn");
    const videoEl = document.getElementById("video");
    const statusEl = document.getElementById("status");
    const logEl = document.getElementById("log");
    const recent = [];
    let stream = null;
    let scanning = false;
    let lastCode = "";
    let lastCodeAt = 0;

    function showStatus(ok, msg) {
      statusEl.className = "status " + (ok ? "ok" : "err");
      statusEl.textContent = msg;
    }

    async function sendScan(skuVal, qtyVal) {
      const sku = String(skuVal || "").trim();
      const qty = Math.max(1, Math.min(999, parseInt(qtyVal || "1", 10) || 1));
      if (!sku) return showStatus(false, "Please enter or scan a barcode / SKU");
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Scanner-Token": TOKEN },
          body: JSON.stringify({ sku, qty })
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "Failed");
        if (navigator.vibrate) navigator.vibrate(50);
        showStatus(true, "Sent to POS: " + sku + " (x" + qty + ")");
        recent.unshift({ sku, qty, time: new Date().toLocaleTimeString() });
        if (recent.length > 8) recent.pop();
        logEl.innerHTML = recent.map(r => "<li><strong>" + r.sku + " × " + r.qty + "</strong><span>" + r.time + "</span></li>").join("");
        skuEl.value = "";
        qtyEl.value = "1";
        skuEl.focus();
      } catch (err) {
        showStatus(false, "Error: " + (err.message || "Could not reach POS"));
      }
    }

    sendBtn.addEventListener("click", () => sendScan(skuEl.value, qtyEl.value));
    skuEl.addEventListener("keydown", (e) => { if (e.key === "Enter") sendScan(skuEl.value, qtyEl.value); });

    function stopCamera() {
      scanning = false;
      if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
      videoEl.style.display = "none";
      camBtn.textContent = "Start Live Camera Scan";
      camBtn.classList.remove("stop");
    }

    camBtn.addEventListener("click", async () => {
      if (scanning) return stopCamera();
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        return showStatus(false, "Browser blocked camera on local HTTP. Use SKU box above or HTTPS.");
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        videoEl.srcObject = stream;
        videoEl.style.display = "block";
        await videoEl.play();
        scanning = true;
        camBtn.textContent = "Stop Camera";
        camBtn.classList.add("stop");

        if ("BarcodeDetector" in window) {
          const detector = new window.BarcodeDetector({ formats: ["code_128", "ean_13", "ean_8", "qr_code", "code_39", "upc_a"] });
          const loop = async () => {
            if (!scanning) return;
            try {
              const codes = await detector.detect(videoEl);
              if (codes && codes.length > 0) {
                const raw = codes[0].rawValue;
                const now = Date.now();
                if (raw && (raw !== lastCode || now - lastCodeAt > 1800)) {
                  lastCode = raw;
                  lastCodeAt = now;
                  await sendScan(raw, qtyEl.value);
                }
              }
            } catch {}
            requestAnimationFrame(loop);
          };
          requestAnimationFrame(loop);
        } else {
          showStatus(false, "Camera started, but BarcodeDetector is not supported in this browser. Type SKU above.");
        }
      } catch (err) {
        showStatus(false, "Camera unavailable: " + (err.message || "Permission denied"));
        stopCamera();
      }
    });
  </script>
</body>
</html>`;
}

function startPhoneScanner(onScan) {
  onScanCallback = onScan;
  if (server && activePort && sessionToken) {
    const ip = getLanIp();
    return Promise.resolve({ active: true, ip, port: activePort, url: `http://${ip}:${activePort}/s/${sessionToken}` });
  }

  sessionToken = crypto.randomBytes(12).toString("hex");

  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || "/", "http://localhost");
      if (req.method === "GET" && reqUrl.pathname === `/s/${sessionToken}`) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        res.end(renderMobileHtml(sessionToken));
        return;
      }

      if (req.method === "POST" && reqUrl.pathname === "/api/scan") {
        const hdrToken = req.headers["x-scanner-token"];
        if (hdrToken !== sessionToken) {
          res.writeHead(401, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Invalid scanner session" }));
          return;
        }
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 4096) req.destroy();
        });
        req.on("end", () => {
          try {
            const parsed = JSON.parse(body || "{}");
            const sku = String(parsed.sku || "").trim();
            const qty = Math.max(1, Math.min(999, Math.floor(Number(parsed.qty) || 1)));
            if (!sku || sku.length > 80) {
              res.writeHead(400, { "Content-Type": "application/json" });
              res.end(JSON.stringify({ ok: false, error: "Invalid SKU" }));
              return;
            }
            if (typeof onScanCallback === "function") {
              onScanCallback({ sku, qty });
            }
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
          } catch {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "Malformed JSON" }));
          }
        });
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    });

    srv.on("error", reject);
    srv.listen(0, "0.0.0.0", () => {
      const addr = srv.address();
      server = srv;
      activePort = typeof addr === "object" && addr ? addr.port : 0;
      const ip = getLanIp();
      resolve({ active: true, ip, port: activePort, url: `http://${ip}:${activePort}/s/${sessionToken}` });
    });
  });
}

function stopPhoneScanner() {
  return new Promise((resolve) => {
    onScanCallback = null;
    sessionToken = null;
    activePort = null;
    if (!server) return resolve({ active: false });
    const closing = server;
    server = null;
    closing.close(() => resolve({ active: false }));
  });
}

module.exports = { startPhoneScanner, stopPhoneScanner };
