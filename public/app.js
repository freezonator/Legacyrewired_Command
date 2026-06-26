"use strict";

// ---- Element handles ----
const $ = (id) => document.getElementById(id);
const traditionInput = $("tradition");
const statementInput = $("statement");
const passageInput = $("passage");
const themeInput = $("theme");
const translationSel = $("translation");
const notesInput = $("notes");
const runBtn = $("runBtn");
const resultCard = $("resultCard");
const resultTitle = $("resultTitle");
const resultMeta = $("resultMeta");
const statusEl = $("status");
const outputEl = $("output");
const copyBtn = $("copyBtn");
const stopBtn = $("stopBtn");

let mode = "passage";
let controller = null;
let rawText = "";

// ---- Tabs ----
document.querySelectorAll(".tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    mode = tab.dataset.mode;
    document.querySelectorAll(".tab").forEach((t) => {
      const on = t === tab;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", on ? "true" : "false");
    });
    $("panel-passage").hidden = mode !== "passage";
    $("panel-theme").hidden = mode !== "theme";
  });
});

// ---- Persist tradition + translation locally so the pastor sets it once ----
try {
  const saved = JSON.parse(localStorage.getItem("exegete.prefs") || "{}");
  if (saved.tradition) traditionInput.value = saved.tradition;
  if (saved.statement) statementInput.value = saved.statement;
  if (saved.translation) translationSel.value = saved.translation;
} catch (_) {}

function savePrefs() {
  try {
    localStorage.setItem("exegete.prefs", JSON.stringify({
      tradition: traditionInput.value,
      statement: statementInput.value,
      translation: translationSel.value,
    }));
  } catch (_) {}
}
[traditionInput, statementInput, translationSel].forEach((el) =>
  el.addEventListener("change", savePrefs));

// ---- Run ----
runBtn.addEventListener("click", run);
[passageInput, themeInput].forEach((el) =>
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); run(); }
  }));

async function run() {
  const query = (mode === "theme" ? themeInput.value : passageInput.value).trim();
  if (!query) {
    flashEmpty(mode === "theme" ? themeInput : passageInput);
    return;
  }
  savePrefs();

  const tradition = [traditionInput.value.trim(), statementInput.value.trim()]
    .filter(Boolean).join("\n\n");

  if (controller) controller.abort();
  controller = new AbortController();

  rawText = "";
  outputEl.innerHTML = '<span class="cursor"></span>';
  resultCard.hidden = false;
  resultTitle.textContent = mode === "theme" ? "Tracing the theme" : "Working through the text";
  resultMeta.textContent = [
    query,
    mode === "passage" ? `anchored on ${translationSel.value}` : "across the whole canon",
    tradition ? `through ${shorten(traditionInput.value.trim() || "your statement of faith")}` : "broadly catholic lens",
  ].filter(Boolean).join("  ·  ");
  statusEl.className = "status";
  statusEl.innerHTML = '<span class="dots">Consulting the lexicons and the text</span>';
  runBtn.disabled = true;
  stopBtn.hidden = false;
  resultCard.scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const res = await fetch("/api/exegesis", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        mode,
        query,
        tradition,
        translation: translationSel.value,
        notes: notesInput.value.trim(),
      }),
    });

    if (!res.ok) {
      const msg = await res.json().catch(() => ({}));
      throw new Error(msg.error || `Request failed (${res.status}).`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split("\n\n");
      buffer = parts.pop() || "";
      for (const part of parts) {
        const line = part.split("\n").find((l) => l.startsWith("data:"));
        if (!line) continue;
        let evt;
        try { evt = JSON.parse(line.slice(5).trim()); } catch (_) { continue; }
        if (evt.error) throw new Error(evt.error);
        if (evt.text) {
          rawText += evt.text;
          renderStreaming();
        }
        if (evt.done) { /* handled at end */ }
      }
    }

    finishRender();
  } catch (err) {
    if (err.name === "AbortError") {
      statusEl.className = "status";
      statusEl.textContent = "Stopped.";
      finishRender();
    } else {
      statusEl.className = "status error";
      statusEl.textContent = err.message || "Something went wrong.";
      if (!rawText) outputEl.innerHTML = "";
    }
  } finally {
    runBtn.disabled = false;
    stopBtn.hidden = true;
    controller = null;
  }
}

stopBtn.addEventListener("click", () => { if (controller) controller.abort(); });

function finishRender() {
  if (!rawText) return;
  outputEl.innerHTML = mdToHtml(rawText);
  resultTitle.textContent = mode === "theme" ? "Canonical study" : "Exegesis";
  if (!statusEl.classList.contains("error")) statusEl.textContent = "";
}

let renderQueued = false;
function renderStreaming() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    outputEl.innerHTML = mdToHtml(rawText) + '<span class="cursor"></span>';
    statusEl.innerHTML = "";
  });
}

function flashEmpty(el) {
  el.focus();
  el.style.borderColor = "#b3261e";
  setTimeout(() => { el.style.borderColor = ""; }, 1200);
}

function shorten(s) { return s.length > 36 ? s.slice(0, 33) + "..." : s; }

// ---- Copy ----
copyBtn.addEventListener("click", async () => {
  if (!rawText) return;
  try {
    await navigator.clipboard.writeText(rawText);
    const old = copyBtn.textContent;
    copyBtn.textContent = "Copied";
    setTimeout(() => { copyBtn.textContent = old; }, 1500);
  } catch (_) {
    copyBtn.textContent = "Copy failed";
    setTimeout(() => { copyBtn.textContent = "Copy"; }, 1500);
  }
});

// ---- Minimal, safe Markdown renderer (headings, emphasis, lists, quotes) ----
function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function inline(s) {
  s = escapeHtml(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/_([^_\n]+)_/g, "<em>$1</em>");
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  return s;
}
function mdToHtml(md) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let html = "";
  let para = [];
  let list = null; // 'ul' | 'ol'
  let quote = [];

  const flushPara = () => {
    if (para.length) { html += "<p>" + inline(para.join(" ")) + "</p>"; para = []; }
  };
  const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
  const flushQuote = () => {
    if (quote.length) { html += "<blockquote>" + inline(quote.join(" ")) + "</blockquote>"; quote = []; }
  };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) { flushAll(); continue; }

    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      flushAll();
      const level = Math.min(Math.max(m[1].length, 2), 4); // # and ## -> h2, ### -> h3
      html += `<h${level}>${inline(m[2])}</h${level}>`;
      continue;
    }
    if (line.match(/^>\s?/)) { flushPara(); flushList(); quote.push(line.replace(/^>\s?/, "")); continue; }
    flushQuote();
    if ((m = line.match(/^\s*[-*]\s+(.*)$/))) {
      flushPara();
      if (list !== "ul") { flushList(); html += "<ul>"; list = "ul"; }
      html += "<li>" + inline(m[1]) + "</li>";
      continue;
    }
    if ((m = line.match(/^\s*\d+\.\s+(.*)$/))) {
      flushPara();
      if (list !== "ol") { flushList(); html += "<ol>"; list = "ol"; }
      html += "<li>" + inline(m[1]) + "</li>";
      continue;
    }
    flushList();
    para.push(line.trim());
  }
  flushAll();
  return html;
}

// ---- PWA: service worker + install button ----
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

let deferredPrompt = null;
const installBtn = $("installBtn");
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  installBtn.hidden = false;
});
installBtn.addEventListener("click", async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
});
window.addEventListener("appinstalled", () => { installBtn.hidden = true; });

// iOS Safari has no beforeinstallprompt. Offer a one-time hint to Add to Home Screen.
(function iosHint() {
  const isiOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.navigator.standalone || window.matchMedia("(display-mode: standalone)").matches;
  if (isiOS && !standalone && !localStorage.getItem("exegete.iosHint")) {
    installBtn.hidden = false;
    installBtn.textContent = "Add to Home Screen";
    installBtn.addEventListener("click", () => {
      alert("To install: tap the Share button in Safari, then choose \"Add to Home Screen.\"");
      localStorage.setItem("exegete.iosHint", "1");
    }, { once: true });
  }
})();
