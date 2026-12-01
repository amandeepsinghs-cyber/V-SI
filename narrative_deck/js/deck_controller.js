/* Vi narrative deck v2 — slide router, scale-to-fit, timer, notes, live-demo iframe.
   No external dependencies. Keys: ←/→ (also PageUp/PageDown/Space), Home/End, S notes, F full screen, T reset timer. */
(function () {
  "use strict";

  var deck = document.getElementById("deck");
  var slides = Array.prototype.slice.call(document.querySelectorAll(".slide"));
  var total = slides.length;
  var fill = document.getElementById("progress-fill");
  var counter = document.getElementById("counter");
  var notesEl = document.getElementById("notes");
  var notesBody = document.getElementById("notes-body");
  var timerEl = document.getElementById("timer");
  var dotsEl = document.getElementById("dots");
  var chapterBtns = Array.prototype.slice.call(document.querySelectorAll(".chapters button"));
  var TARGET_SEC = 15 * 60;
  var current = 0;
  var started = Date.now();

  /* ── scale the 1440×900 canvas to the viewport (no page scroll) ── */
  function fit() {
    var s = Math.min(window.innerWidth / 1440, window.innerHeight / 900);
    var x = Math.max(0, (window.innerWidth - 1440 * s) / 2);
    var y = Math.max(0, (window.innerHeight - 900 * s) / 2);
    deck.style.transform = "translate(" + x + "px," + y + "px) scale(" + s + ")";
  }
  window.addEventListener("resize", fit);
  fit();

  /* ── dots ── */
  slides.forEach(function (_, i) {
    var d = document.createElement("i");
    d.title = "Slide " + (i + 1);
    d.addEventListener("click", function () { go(i); });
    dotsEl.appendChild(d);
  });

  function go(n) {
    n = Math.max(0, Math.min(total - 1, n));
    slides[current].classList.remove("active");
    current = n;
    var s = slides[current];
    s.classList.add("active");
    fill.style.width = ((current + 1) / total * 100).toFixed(1) + "%";
    counter.textContent = (current + 1) + " / " + total;
    if (prevBtn) prevBtn.disabled = current === 0;
    if (nextBtn) nextBtn.disabled = current === total - 1;
    Array.prototype.forEach.call(dotsEl.children, function (d, i) { d.classList.toggle("on", i === current); });
    var ch = s.getAttribute("data-chapter");
    chapterBtns.forEach(function (b) { b.classList.toggle("on", b.getAttribute("data-chapter") === ch); });
    notesBody.textContent = s.getAttribute("data-notes") || "";
    if (history.replaceState) history.replaceState(null, "", "#" + (current + 1));
    if (s.id === "s-live") loadDemo(activeDemo || "OPEN");
  }

  var prevBtn = document.getElementById("btn-prev");
  var nextBtn = document.getElementById("btn-next");
  prevBtn.addEventListener("click", function () { go(current - 1); });
  nextBtn.addEventListener("click", function () { go(current + 1); });

  chapterBtns.forEach(function (b) {
    b.addEventListener("click", function () {
      var ch = b.getAttribute("data-chapter");
      for (var i = 0; i < total; i++) { if (slides[i].getAttribute("data-chapter") === ch) { go(i); return; } }
    });
  });

  /* ── timer ── */
  function pad(v) { return (v < 10 ? "0" : "") + v; }
  function tick() {
    var sec = Math.floor((Date.now() - started) / 1000);
    timerEl.textContent = pad(Math.floor(sec / 60)) + ":" + pad(sec % 60) + " / 15:00";
    timerEl.classList.toggle("over", sec > TARGET_SEC);
  }
  setInterval(tick, 1000);
  tick();

  /* ── notes + full screen ── */
  function toggleNotes() { notesEl.classList.toggle("show"); }
  function toggleFull() {
    if (!document.fullscreenElement) { (document.documentElement.requestFullscreen || function () {}).call(document.documentElement); }
    else if (document.exitFullscreen) { document.exitFullscreen(); }
  }
  document.getElementById("btn-notes").addEventListener("click", toggleNotes);
  document.getElementById("btn-full").addEventListener("click", toggleFull);

  document.addEventListener("keydown", function (e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target && e.target.tagName;
    if (t === "INPUT" || t === "TEXTAREA") return;
    switch (e.key) {
      case "ArrowRight": case "PageDown": case " ": e.preventDefault(); go(current + 1); break;
      case "ArrowLeft": case "PageUp": e.preventDefault(); go(current - 1); break;
      case "Home": go(0); break;
      case "End": go(total - 1); break;
      case "s": case "S": toggleNotes(); break;
      case "f": case "F": toggleFull(); break;
      case "t": case "T": started = Date.now(); tick(); break;
    }
  });

  /* ── live demo iframe (same origin; the deck is served at /deck/ by the app) ── */
  var frame = document.getElementById("demo-frame");
  var frameBox = document.getElementById("frame-box");
  var frameUrl = document.getElementById("frame-url");
  var placeholder = document.getElementById("frame-ph");
  var demoBtns = Array.prototype.slice.call(document.querySelectorAll(".dbtn"));
  var activeDemo = null;

  function loadDemo(id) {
    var btn = null;
    demoBtns.forEach(function (b) { if (b.getAttribute("data-demo") === id) btn = b; });
    if (!btn) return;
    var url = btn.getAttribute("data-src");
    var desktop = btn.getAttribute("data-view") === "desktop";
    demoBtns.forEach(function (b) { b.classList.toggle("on", b === btn); });
    frameBox.classList.toggle("desktop", desktop);
    frameUrl.textContent = url;
    activeDemo = id;
    // Opened from disk (file://): there is no app at "/", so keep the placeholder instead of loading the filesystem root.
    if (location.protocol === "file:") {
      if (placeholder) placeholder.textContent = "Live app loads here when the deck is served by the Vi app at /deck/ (" + url + ").";
      return;
    }
    if (frame.getAttribute("src") !== url) {
      frame.setAttribute("src", url);
      if (placeholder) placeholder.style.display = "none";
    }
  }
  demoBtns.forEach(function (b) {
    b.addEventListener("click", function () { loadDemo(b.getAttribute("data-demo")); });
  });

  /* ── start ── */
  var start = parseInt((location.hash || "").replace("#", ""), 10);
  slides.forEach(function (s) { s.classList.remove("active"); });
  slides[0].classList.add("active");
  go(isNaN(start) ? 0 : start - 1);
})();
