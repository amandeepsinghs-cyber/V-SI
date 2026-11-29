/* ─────────────────────────────────────────────────────────────────────────
   vsi_app.js — Multimodal Vision, Vernacular Voice/Chat, A4 Report & Email UI
   ───────────────────────────────────────────────────────────────────────── */

(function () {
  "use strict";

  let BOOT = null;
  let activeSceneId = "mining_oil_washdown";
  let activePersonaId = "P02";
  let activeLang = "en";
  let activeSourceMode = "mobile_camera";
  let customImageB64 = null;
  let activeReport = null;
  let audioEnabled = false;

  const params = new URLSearchParams(window.location.search);
  if (params.get("scene")) activeSceneId = params.get("scene");
  if (params.get("persona")) activePersonaId = params.get("persona");

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function appendChat(role, text, citeLabel) {
    const stream = document.getElementById("chat-stream");
    const div = document.createElement("div");
    div.className = "msg " + role;
    div.textContent = text;
    if (citeLabel) {
      const br = document.createElement("div");
      const pill = document.createElement("span");
      pill.className = "cite-pill";
      pill.textContent = citeLabel;
      br.appendChild(pill);
      div.appendChild(br);
    }
    stream.appendChild(div);
    stream.scrollTop = stream.scrollHeight;
  }

  function speakIfEnabled(text, langCode) {
    if (!audioEnabled || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text.slice(0, 320));
      u.lang = (langCode === "hi" || langCode === "mewari") ? "hi-IN" : "en-IN";
      u.rate = 1.02;
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }

  function switchCanvasTab(tabKey) {
    document.querySelectorAll(".c-tab").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-tab") === tabKey);
    });
    document.querySelectorAll(".c-pane").forEach(function (p) {
      p.classList.toggle("active", p.id === "pane-" + tabKey);
    });
  }

  function renderBoundingBoxes(detections) {
    const vp = document.getElementById("camera-viewport");
    vp.querySelectorAll(".bbox").forEach(function (el) { el.remove(); });
    (detections || []).forEach(function (d) {
      const box = document.createElement("div");
      box.className = "bbox";
      box.style.left = d.box[0] + "%";
      box.style.top = d.box[1] + "%";
      box.style.width = d.box[2] + "%";
      box.style.height = d.box[3] + "%";
      box.style.borderColor = d.color || "#DC2626";
      const lbl = document.createElement("span");
      lbl.style.background = d.color || "#DC2626";
      lbl.textContent = d.label;
      box.appendChild(lbl);
      vp.appendChild(box);
    });
  }

  function renderCitationsPane(data) {
    const sop = data.sopCitation;
    const drona = data.dronaMatch;
    const stepsHtml = (sop.mandatoryProcedure || []).map(function (s) {
      return "<li style='margin-bottom:5px;'>" + esc(s) + "</li>";
    }).join("");

    document.getElementById("citations-content").innerHTML =
      '<div class="evidence-card sop">' +
        '<div style="font-family:var(--mono);font-size:11px;font-weight:700;color:var(--g-red);">EXACT SOP CLAUSE VIOLATED · ' + esc(sop.sopId + " (" + sop.lineRange + ")") + '</div>' +
        '<h3 style="margin:5px 0 6px;color:var(--v-navy);font-size:16px;">' + esc(sop.title) + '</h3>' +
        '<div style="font-size:12.5px;color:var(--muted);margin-bottom:6px;"><strong>' + esc(sop.section) + ' · ' + esc(sop.criticalRisk) + '</strong></div>' +
        '<blockquote style="margin:0;padding:10px 12px;background:#FEF2F2;border-radius:7px;font-size:13px;color:#7F1D1D;">"' + esc(sop.exactQuote) + '"</blockquote>' +
        '<div style="margin-top:10px;font-size:13px;"><strong>Step-by-Step Mandatory Mitigation:</strong><ol style="margin:6px 0 0;padding-left:18px;">' + stepsHtml + '</ol></div>' +
      '</div>' +

      '<div class="evidence-card drona">' +
        '<div style="font-family:var(--mono);font-size:11px;font-weight:700;color:var(--g-blue);">INSTITUTIONAL MEMORY MATCH · ' + esc(drona.cardId) + '</div>' +
        '<h3 style="margin:5px 0 4px;color:var(--v-navy);font-size:15.5px;">' + esc(drona.site + " — " + drona.asset) + '</h3>' +
        '<div style="font-size:12px;color:var(--dim);margin-bottom:6px;">Authored by: ' + esc(drona.author) + '</div>' +
        '<div style="font-size:13px;"><strong>ICAM (PEEPO) Root Cause:</strong> ' + esc(drona.icamRootCause) + '</div>' +
        '<div style="font-size:13px;margin-top:5px;"><strong>Proven Intervention:</strong> ' + esc(drona.verifiedFix) + '</div>' +
        '<div style="font-size:13px;margin-top:6px;padding:7px 10px;background:#ECFDF5;color:#065F46;border-radius:6px;font-weight:600;">4-Lever Uptime &amp; Recovery Protected: ' + esc(drona.recoveryUptimeNote) + '</div>' +
      '</div>' +

      '<div class="evidence-card stops">' +
        '<div style="font-family:var(--mono);font-size:11px;font-weight:700;color:#92400E;">STATUTORY STOPS_AT BOUNDARY</div>' +
        '<div style="font-size:13px;margin-top:3px;">' + esc(data.stopsAtBoundary || "V-SI guides and drafts; certified human authority approves permits and statutory reports.") + '</div>' +
      '</div>';
  }

  async function runVisionScan() {
    const resp = await fetch("/api/vision-analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sceneId: activeSceneId,
        personaId: activePersonaId,
        language: activeLang,
        sourceMode: activeSourceMode,
        imageBase64: customImageB64
      })
    });
    const data = await resp.json();
    if (!data.ok) return;

    if (!customImageB64 && data.scene && data.scene.photoUrl) {
      document.getElementById("camera-img").src = data.scene.photoUrl;
    }
    renderBoundingBoxes(customImageB64 ? [] : data.scene.detections);

    const badge = document.getElementById("conn-badge");
    badge.textContent = data.persona.offlineSyncRequired
      ? "⚡ Offline Edge Pack Synced (" + data.persona.connectivityZone + ")"
      : "🟢 Plant Network (" + data.engineMode + ")";

    appendChat(
      "alert",
      "🚨 " + data.alertBanner + "\n" + data.spokenAlert,
      data.sopCitation.sopId + " (" + data.sopCitation.lineRange + ") · " + data.dronaMatch.cardId
    );
    speakIfEnabled(data.spokenAlert, activeLang);
    renderCitationsPane(data);
  }

  async function sendChat(msgText) {
    const text = String(msgText || "").trim();
    if (!text) return;
    appendChat("user", text);
    document.getElementById("chat-inp").value = "";

    // Natural command shortcut: if user asks to generate report, also build it right on Tab 2!
    if (/\b(report|wcr|dossier|email|send|bhej)\b/i.test(text)) {
      await buildDraftReport();
      appendChat("bot", "Drafted the branded Vedanta A4 Field Report on the right canvas and staged recipient amandeepsinghs@google.com. Per our statutory stopsAt gate, please click 'Approve & Email Report Live' on Tab 2 to dispatch.", "STOPS_AT HUMAN APPROVAL GATE");
      switchCanvasTab("report");
      return;
    }

    const resp = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: text,
        sceneId: activeSceneId,
        personaId: activePersonaId,
        language: activeLang
      })
    });
    const data = await resp.json();
    if (!data.ok) return;
    appendChat("bot", data.reply, data.sopCitation.sopId + " · " + data.dronaMatch.cardId);
    speakIfEnabled(data.reply, data.languageUsed);
    renderCitationsPane({
      sopCitation: data.sopCitation,
      dronaMatch: data.dronaMatch,
      stopsAtBoundary: "V-SI provides grounded guidance; physical isolation and statutory sign-off remain human-held."
    });
  }

  async function buildDraftReport() {
    const recipient = document.getElementById("report-email-inp").value.trim() || "amandeepsinghs@google.com";
    const resp = await fetch("/api/generate-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sceneId: activeSceneId,
        personaId: activePersonaId,
        recipientEmail: recipient,
        operatorNote: "Scanned via V-SI Multimodal Lens; immediate non-SOP action halted and containment initiated."
      })
    });
    const data = await resp.json();
    if (!data.ok) return;
    activeReport = data.report;
    const iframe = document.getElementById("report-preview-iframe");
    iframe.srcdoc = activeReport.renderedHtml;
    document.getElementById("approve-send-btn").disabled = false;
    document.getElementById("email-toast").classList.remove("show");
    switchCanvasTab("report");
  }

  async function approveAndSendReport() {
    if (!activeReport) await buildDraftReport();
    const btn = document.getElementById("approve-send-btn");
    btn.disabled = true;
    btn.textContent = "Dispatching to Gmail & Lakehouse...";

    const recipient = document.getElementById("report-email-inp").value.trim() || "amandeepsinghs@google.com";
    const resp = await fetch("/api/approve-and-send-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        reportId: activeReport.reportId,
        recipientEmail: recipient,
        humanClickConfirmed: true
      })
    });
    const data = await resp.json();
    btn.textContent = "✓ Approved & Dispatched";
    if (!data.ok) {
      btn.disabled = false;
      btn.textContent = "✓ Approve & Email Report Live";
      return;
    }

    activeReport = data.report;
    document.getElementById("report-preview-iframe").srcdoc = activeReport.renderedHtml;

    const toast = document.getElementById("email-toast");
    const del = data.emailDelivery;
    toast.textContent = "✅ Report " + activeReport.reportId + " approved! Delivery (" + del.deliveryMode + " → " + recipient + "): " + del.detail + " | Flywheel: Indexed new card " + data.flywheelWriteback.newDronaCardId + " (" + data.totalDronaCards + " total DRONA cards in Lakehouse).";
    toast.classList.add("show");

    appendChat("bot", "✅ Approved & dispatched " + activeReport.reportId + " to " + recipient + " (" + del.deliveryMode + "), and indexed " + data.flywheelWriteback.newDronaCardId + " into vedanta_gold_kb!", activeReport.reportId);

    // Refresh bootstrap to update Lakehouse Flywheel tab
    await refreshFlywheel();
  }

  async function refreshFlywheel() {
    const r = await fetch("/api/bootstrap");
    const b = await r.json();
    if (!b.ok) return;
    BOOT = b;
    document.getElementById("drona-total-count").textContent = b.dronaCards.length;
    const rows = (b.flywheelLedger || []).map(function (x) {
      return '<tr>' +
        '<td style="font-family:var(--mono);font-size:11.5px;">' + esc(x.ingestedAt) + '</td>' +
        '<td style="font-family:var(--mono);font-weight:700;color:var(--g-blue);">' + esc(x.newDronaCardId) + '</td>' +
        '<td>' + esc(x.reportId) + '</td>' +
        '<td>' + esc(x.site) + '</td>' +
        '<td><code>' + esc(x.recipientEmail) + '</code> (' + esc(x.deliveryMode) + ')</td>' +
      '</tr>';
    }).join("");
    document.getElementById("flywheel-ledger-body").innerHTML =
      rows || '<tr><td colspan="5" style="color:var(--dim);">Approve &amp; send a field report on Tab 2 to watch live BigQuery Gold ingestion append here.</td></tr>';
  }

  async function init() {
    const resp = await fetch("/api/bootstrap");
    BOOT = await resp.json();

    // Populate 27 personas dropdown
    const pSel = document.getElementById("persona-select");
    pSel.innerHTML = (BOOT.manifest.personas || []).map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === activePersonaId ? ' selected' : '') + '>' +
        esc(p.id + " · " + p.title + " (" + (p.isThirdParty ? "3P" : "Int") + ")") + '</option>';
    }).join("");
    pSel.addEventListener("change", function () {
      activePersonaId = pSel.value;
      runVisionScan();
    });

    // Language selector
    const lSel = document.getElementById("lang-select");
    lSel.addEventListener("change", function () {
      activeLang = lSel.value;
      runVisionScan();
    });

    // Scene buttons
    const scenesObj = BOOT.demoScenes || {};
    const scContainer = document.getElementById("scene-pills");
    function renderScenePills() {
      scContainer.innerHTML = Object.keys(scenesObj).map(function (k) {
        const sc = scenesObj[k];
        const shortLbl = sc.title.split("·")[0].trim();
        return '<button type="button" class="sc-pill' + (k === activeSceneId ? ' active' : '') + '" data-sc="' + esc(k) + '">' + esc(shortLbl) + '</button>';
      }).join("");
      scContainer.querySelectorAll(".sc-pill").forEach(function (btn) {
        btn.addEventListener("click", function () {
          activeSceneId = btn.getAttribute("data-sc");
          customImageB64 = null;
          activePersonaId = scenesObj[activeSceneId].personaId;
          pSel.value = activePersonaId;
          renderScenePills();
          runVisionScan();
          buildDraftReport();
        });
      });
    }
    renderScenePills();

    // Source mode chips (Mobile Camera vs Existing CCTV)
    document.querySelectorAll(".mode-chip").forEach(function (mc) {
      mc.addEventListener("click", function () {
        activeSourceMode = mc.getAttribute("data-mode");
        document.querySelectorAll(".mode-chip").forEach(function (x) { x.classList.toggle("active", x === mc); });
        runVisionScan();
      });
    });

    // Camera Scan & File Upload (supports mobile rear camera capture="environment" AND laptop file pick!)
    document.getElementById("scan-now-btn").addEventListener("click", runVisionScan);
    const fileInp = document.getElementById("photo-file-inp");
    document.getElementById("upload-photo-btn").addEventListener("click", function () { fileInp.click(); });
    fileInp.addEventListener("change", function () {
      const f = fileInp.files && fileInp.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = function (ev) {
        customImageB64 = ev.target.result;
        document.getElementById("camera-img").src = customImageB64;
        runVisionScan();
      };
      reader.readAsDataURL(f);
    });

    // Quick prompt chips & chat input
    document.querySelectorAll(".qp-btn").forEach(function (b) {
      b.addEventListener("click", function () { sendChat(b.getAttribute("data-prompt")); });
    });
    document.getElementById("send-chat-btn").addEventListener("click", function () {
      sendChat(document.getElementById("chat-inp").value);
    });
    document.getElementById("chat-inp").addEventListener("keydown", function (e) {
      if (e.key === "Enter") sendChat(document.getElementById("chat-inp").value);
    });

    // Voice Microphone (Web Speech API) & Voice TTS Toggle
    const audioBtn = document.getElementById("toggle-tts-btn");
    audioBtn.addEventListener("click", function () {
      audioEnabled = !audioEnabled;
      audioBtn.textContent = audioEnabled ? "🔊 Voice Audio: ON" : "🔈 Voice Audio: OFF";
    });

    const micBtn = document.getElementById("mic-btn");
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = false;
      micBtn.addEventListener("click", function () {
        rec.lang = (activeLang === "hi" || activeLang === "mewari") ? "hi-IN" : "en-IN";
        micBtn.classList.add("listening");
        rec.start();
      });
      rec.onresult = function (ev) {
        micBtn.classList.remove("listening");
        const transcript = ev.results[0][0].transcript;
        sendChat(transcript);
      };
      rec.onerror = rec.onend = function () { micBtn.classList.remove("listening"); };
    } else {
      micBtn.title = "Browser SpeechRecognition unavailable — type or use quick chips";
    }

    // Canvas tabs & Report actions
    document.querySelectorAll(".c-tab").forEach(function (b) {
      b.addEventListener("click", function () { switchCanvasTab(b.getAttribute("data-tab")); });
    });
    document.getElementById("generate-report-btn").addEventListener("click", buildDraftReport);
    document.getElementById("approve-send-btn").addEventListener("click", approveAndSendReport);
    document.getElementById("print-report-btn").addEventListener("click", function () {
      const ifr = document.getElementById("report-preview-iframe");
      if (ifr && ifr.contentWindow) ifr.contentWindow.print();
    });

    await refreshFlywheel();
    await runVisionScan();
    await buildDraftReport();
    switchCanvasTab("citations");
  }

  init();
})();
