"use strict";

const $ = (id) => document.getElementById(id);

let sb = null;           // Supabase client
let cfg = {};            // public config from /api/config
let session = null;      // current auth session
let profile = null;      // current profile row
let mode = "passage";
let controller = null;
let rawText = "";
let currentStudy = null; // { mode, query, tradition, translation, notes } for saving

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
init();

async function init() {
  try {
    cfg = await (await fetch("/api/config")).json();
  } catch (_) {
    cfg = {};
  }

  if (!cfg.configured || !window.supabase) {
    // Backend not wired yet: show the tool without auth so it can be previewed.
    showScreen("app");
    accountBarConfigless();
    wireStudy();
    return;
  }

  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });

  applyPriceLabels();
  wireAuth();
  wireStudy();
  wireAccount();

  sb.auth.onAuthStateChange((_event, s) => {
    session = s;
    route();
  });

  const { data } = await sb.auth.getSession();
  session = data.session;
  await route();
}

// ---------------------------------------------------------------------------
// Routing between screens
// ---------------------------------------------------------------------------
function showScreen(name) {
  ["loading", "auth", "paywall", "app"].forEach((s) => {
    const el = $("screen-" + s);
    if (el) el.hidden = s !== name;
  });
}

async function route() {
  const params = new URLSearchParams(location.search);

  if (!session) {
    showScreen("auth");
    return;
  }

  // Returning from Stripe checkout: reconcile straight from Stripe (does not
  // depend on the webhook), then fall back to a short poll if needed.
  if (params.get("checkout") === "success") {
    showScreen("loading");
    $("screen-loading").querySelector("p").textContent = "Confirming your membership...";
    try { await authedFetch("/api/sync", { method: "POST", body: "{}" }); } catch (_) {}
    await waitForAccess(6);
    history.replaceState({}, "", "/");
  }

  await loadProfile();

  if (hasAccess()) {
    enterApp();
  } else {
    enterPaywall();
  }
}

async function loadProfile() {
  if (!sb || !session) return;
  const { data } = await sb.from("profiles").select("*").eq("id", session.user.id).single();
  profile = data || null;
}

function hasAccess() {
  return profile && (profile.subscription_status === "trialing" || profile.subscription_status === "active");
}

async function waitForAccess(tries) {
  for (let i = 0; i < tries; i++) {
    await loadProfile();
    if (hasAccess()) return true;
    await sleep(1500);
  }
  return false;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// Auth screen (magic link)
// ---------------------------------------------------------------------------
function wireAuth() {
  const ref = $("referral");
  const other = $("referralOther");
  ref.addEventListener("change", () => {
    other.hidden = ref.value !== "Other";
    if (!other.hidden) other.focus();
  });
  $("magicBtn").addEventListener("click", sendMagicLink);
  $("email").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); sendMagicLink(); }
  });
}

async function sendMagicLink() {
  const email = $("email").value.trim();
  const msg = $("authMsg");
  if (!email || !email.includes("@")) {
    msg.className = "status error";
    msg.textContent = "Enter a valid email address.";
    return;
  }
  const ref = $("referral").value;
  const refOther = $("referralOther").value.trim();
  $("magicBtn").disabled = true;
  msg.className = "status";
  msg.textContent = "Sending your link...";

  const { error } = await sb.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: location.origin,
      data: {
        referral_source: ref || null,
        referral_other: ref === "Other" ? refOther : null,
      },
    },
  });

  $("magicBtn").disabled = false;
  if (error) {
    msg.className = "status error";
    msg.textContent = error.message || "Could not send the link. Try again.";
  } else {
    msg.className = "status ok";
    msg.textContent = "Check your inbox. Tap the link on this device to come back signed in.";
  }
}

// ---------------------------------------------------------------------------
// Paywall
// ---------------------------------------------------------------------------
function applyPriceLabels() {
  if (cfg.priceMonthlyLabel) $("monthlyPrice").textContent = cfg.priceMonthlyLabel;
  if (cfg.priceAnnualLabel) $("annualPrice").textContent = cfg.priceAnnualLabel;
}

function enterPaywall() {
  showScreen("paywall");
  $("paywallEmail").textContent = session.user.email;
  document.querySelectorAll(".plan").forEach((btn) => {
    btn.onclick = () => startCheckout(btn.dataset.plan);
  });
  $("signOutPaywall").onclick = signOut;
  $("refreshStatus").onclick = async () => {
    const msg = $("payMsg");
    msg.className = "status";
    msg.textContent = "Checking with Stripe...";
    try { await authedFetch("/api/sync", { method: "POST", body: "{}" }); } catch (_) {}
    await loadProfile();
    if (hasAccess()) enterApp();
    else { msg.className = "status error"; msg.textContent = "No active membership found yet. If you just paid, give it a few seconds and try again."; }
  };
}

async function startCheckout(plan) {
  const msg = $("payMsg");
  if (!cfg.billingConfigured) {
    msg.className = "status error";
    msg.textContent = "Billing is not set up yet. Add the Stripe price IDs in the project settings.";
    return;
  }
  const priceId = plan === "annual" ? cfg.priceAnnual : cfg.priceMonthly;
  msg.className = "status";
  msg.textContent = "Opening secure checkout...";
  document.querySelectorAll(".plan").forEach((b) => (b.disabled = true));
  try {
    const res = await authedFetch("/api/checkout", {
      method: "POST",
      body: JSON.stringify({ priceId, origin: location.origin }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not start checkout.");
    location.href = data.url;
  } catch (err) {
    msg.className = "status error";
    msg.textContent = err.message;
    document.querySelectorAll(".plan").forEach((b) => (b.disabled = false));
  }
}

// ---------------------------------------------------------------------------
// Account bar
// ---------------------------------------------------------------------------
function wireAccount() {
  $("signOutBtn").onclick = signOut;
  $("manageBtn").onclick = openPortal;
  $("historyBtn").onclick = toggleHistory;
  $("closeHistory").onclick = () => { $("historyView").hidden = true; };
}

function accountBarConfigless() {
  // Preview mode without a backend: hide account controls.
  const bar = document.querySelector(".account-bar");
  if (bar) bar.style.display = "none";
}

function enterApp() {
  showScreen("app");
  $("acctEmail").textContent = session.user.email;
  const pill = $("statusPill");
  if (profile.subscription_status === "trialing") {
    const left = daysLeft(profile.trial_ends_at);
    pill.textContent = left != null ? `Free trial: ${left} day${left === 1 ? "" : "s"} left` : "Free trial";
    pill.className = "pill trial";
  } else if (profile.subscription_status === "active") {
    pill.textContent = profile.plan === "annual" ? "Member (annual)" : "Member (monthly)";
    pill.className = "pill active";
  } else {
    pill.textContent = "Member";
    pill.className = "pill";
  }
}

function daysLeft(iso) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.max(0, Math.ceil(ms / 86400000));
}

async function openPortal() {
  try {
    const res = await authedFetch("/api/portal", {
      method: "POST",
      body: JSON.stringify({ origin: location.origin }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Could not open billing.");
    location.href = data.url;
  } catch (err) {
    alert(err.message);
  }
}

async function signOut() {
  await sb.auth.signOut();
  profile = null;
  session = null;
  location.href = "/";
}

// ---------------------------------------------------------------------------
// Study tool
// ---------------------------------------------------------------------------
function wireStudy() {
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

  try {
    const saved = JSON.parse(localStorage.getItem("exegete.prefs") || "{}");
    if (saved.tradition) $("tradition").value = saved.tradition;
    if (saved.statement) $("statement").value = saved.statement;
    if (saved.translation) $("translation").value = saved.translation;
  } catch (_) {}

  ["tradition", "statement", "translation"].forEach((id) =>
    $(id).addEventListener("change", savePrefs));

  $("runBtn").addEventListener("click", run);
  ["passage", "theme"].forEach((id) =>
    $(id).addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); run(); }
    }));

  $("copyBtn").addEventListener("click", copyResult);
  $("printBtn").addEventListener("click", printResult);
  $("exportBtn").addEventListener("click", exportResult);
  $("stopBtn").addEventListener("click", () => { if (controller) controller.abort(); });
}

function savePrefs() {
  try {
    localStorage.setItem("exegete.prefs", JSON.stringify({
      tradition: $("tradition").value,
      statement: $("statement").value,
      translation: $("translation").value,
    }));
  } catch (_) {}
}

async function authedFetch(url, opts = {}) {
  const headers = Object.assign({ "content-type": "application/json" }, opts.headers || {});
  if (sb) {
    const { data } = await sb.auth.getSession();
    if (data.session) headers["Authorization"] = `Bearer ${data.session.access_token}`;
  }
  return fetch(url, Object.assign({}, opts, { headers }));
}

async function run() {
  const query = (mode === "theme" ? $("theme").value : $("passage").value).trim();
  if (!query) { flashEmpty(mode === "theme" ? $("theme") : $("passage")); return; }
  savePrefs();

  const tradition = [$("tradition").value.trim(), $("statement").value.trim()].filter(Boolean).join("\n\n");
  const translation = $("translation").value;
  const notes = $("notes").value.trim();
  currentStudy = { mode, query, tradition, translation, notes };

  if (controller) controller.abort();
  controller = new AbortController();

  rawText = "";
  $("historyView").hidden = true;
  $("output").innerHTML = '<span class="cursor"></span>';
  $("resultCard").hidden = false;
  $("resultTitle").textContent = mode === "theme" ? "Tracing the theme" : "Working through the text";
  $("resultMeta").textContent = [
    query,
    mode === "passage" ? `anchored on ${translation}` : "across the whole canon",
    $("tradition").value.trim() ? `through ${shorten($("tradition").value.trim())}` : "broadly catholic lens",
  ].filter(Boolean).join("  ·  ");
  setStatus("Consulting the lexicons and the text", "dots");
  $("runBtn").disabled = true;
  $("stopBtn").hidden = false;
  $("resultCard").scrollIntoView({ behavior: "smooth", block: "start" });

  try {
    const res = await authedFetch("/api/exegesis", {
      method: "POST",
      signal: controller.signal,
      body: JSON.stringify({ mode, query, tradition, translation, notes }),
    });

    if (!res.ok) {
      const m = await res.json().catch(() => ({}));
      if (m.code === "auth") { await route(); }
      if (m.code === "subscribe") { enterPaywall(); }
      throw new Error(m.error || `Request failed (${res.status}).`);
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
        if (evt.text) { rawText += evt.text; renderStreaming(); }
      }
    }
    finishRender();
    saveStudy();
  } catch (err) {
    if (err.name === "AbortError") { setStatus("Stopped.", ""); finishRender(); }
    else {
      setStatus(err.message || "Something went wrong.", "error");
      if (!rawText) $("output").innerHTML = "";
    }
  } finally {
    $("runBtn").disabled = false;
    $("stopBtn").hidden = true;
    controller = null;
  }
}

function setStatus(text, kind) {
  const el = $("status");
  el.className = "status" + (kind === "error" ? " error" : kind === "ok" ? " ok" : "");
  if (kind === "dots") el.innerHTML = `<span class="dots">${text}</span>`;
  else el.textContent = text;
}

let renderQueued = false;
function renderStreaming() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => {
    renderQueued = false;
    $("output").innerHTML = mdToHtml(rawText) + '<span class="cursor"></span>';
    $("status").innerHTML = "";
  });
}

function finishRender() {
  if (!rawText) return;
  $("output").innerHTML = mdToHtml(rawText);
  $("resultTitle").textContent = mode === "theme" ? "Canonical study" : "Exegesis";
  if (!$("status").classList.contains("error")) $("status").textContent = "";
}

async function saveStudy() {
  if (!sb || !session || !rawText || !currentStudy) return;
  try {
    await sb.from("studies").insert({
      user_id: session.user.id,
      mode: currentStudy.mode,
      query: currentStudy.query,
      tradition: currentStudy.tradition || null,
      translation: currentStudy.translation || null,
      notes: currentStudy.notes || null,
      content: rawText,
    });
  } catch (_) {}
}

function flashEmpty(el) {
  el.focus();
  el.style.borderColor = "#b3261e";
  setTimeout(() => { el.style.borderColor = ""; }, 1200);
}
function shorten(s) { return s.length > 36 ? s.slice(0, 33) + "..." : s; }

// ---------------------------------------------------------------------------
// Copy / Print / Export
// ---------------------------------------------------------------------------
async function copyResult() {
  if (!rawText) return;
  try {
    await navigator.clipboard.writeText(rawText);
    flashBtn($("copyBtn"), "Copied");
  } catch (_) { flashBtn($("copyBtn"), "Copy failed"); }
}

function printResult() {
  if (!rawText) return;
  const title = ($("resultMeta").textContent || "Study").split("  ·  ")[0];
  const win = window.open("", "_blank");
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>body{font-family:Georgia,serif;max-width:680px;margin:40px auto;padding:0 20px;line-height:1.6;color:#1c2433}
    h1{font-size:1.3rem}h2{font-size:1.15rem;border-top:1px solid #ddd;padding-top:.5em;margin-top:1.4em}
    h3{font-size:1.02rem;color:#8a6a1f}blockquote{border-left:3px solid #c9a44a;margin:.6em 0;padding-left:1em;color:#555;font-style:italic}
    .meta{color:#777;font-size:.85rem;margin-bottom:1.5em}</style></head><body>
    <h1>The Exegete's Desk</h1><p class="meta">${escapeHtml($("resultMeta").textContent || "")}</p>
    ${mdToHtml(rawText)}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 300);
}

function exportResult() {
  if (!rawText) return;
  const name = (currentStudy && currentStudy.query ? currentStudy.query : "study")
    .replace(/[^a-z0-9]+/gi, "-").toLowerCase().slice(0, 40);
  const header = `# The Exegete's Desk\n\n_${$("resultMeta").textContent || ""}_\n\n`;
  const blob = new Blob([header + rawText], { type: "text/markdown" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${name || "study"}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

function flashBtn(btn, text) {
  const old = btn.textContent;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = old; }, 1500);
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------
async function toggleHistory() {
  const view = $("historyView");
  if (!view.hidden) { view.hidden = true; return; }
  view.hidden = false;
  $("resultCard").hidden = true;
  view.scrollIntoView({ behavior: "smooth", block: "start" });
  const list = $("historyList");
  list.innerHTML = '<p class="muted">Loading...</p>';
  const { data, error } = await sb.from("studies")
    .select("id,mode,query,translation,created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) { list.innerHTML = '<p class="status error">Could not load history.</p>'; return; }
  if (!data.length) { list.innerHTML = '<p class="muted">No saved studies yet. Run one and it will appear here.</p>'; return; }
  list.innerHTML = "";
  data.forEach((row) => {
    const item = document.createElement("button");
    item.className = "history-item";
    const when = new Date(row.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    item.innerHTML = `<span class="hi-q">${escapeHtml(row.query)}</span>
      <span class="hi-meta">${row.mode === "theme" ? "Theme" : (row.translation || "Passage")} · ${when}</span>`;
    item.onclick = () => openStudy(row.id);
    list.appendChild(item);
  });
}

async function openStudy(id) {
  const { data, error } = await sb.from("studies").select("*").eq("id", id).single();
  if (error || !data) return;
  rawText = data.content;
  currentStudy = { mode: data.mode, query: data.query, tradition: data.tradition, translation: data.translation, notes: data.notes };
  mode = data.mode;
  $("historyView").hidden = true;
  $("resultCard").hidden = false;
  $("resultTitle").textContent = data.mode === "theme" ? "Canonical study" : "Exegesis";
  const when = new Date(data.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  $("resultMeta").textContent = [data.query, data.mode === "passage" ? data.translation : "whole canon", when].filter(Boolean).join("  ·  ");
  $("status").textContent = "";
  $("output").innerHTML = mdToHtml(rawText);
  $("resultCard").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---------------------------------------------------------------------------
// Minimal, safe Markdown renderer
// ---------------------------------------------------------------------------
function escapeHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
  const lines = String(md).replace(/\r\n/g, "\n").split("\n");
  let html = "", para = [], list = null, quote = [];
  const flushPara = () => { if (para.length) { html += "<p>" + inline(para.join(" ")) + "</p>"; para = []; } };
  const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
  const flushQuote = () => { if (quote.length) { html += "<blockquote>" + inline(quote.join(" ")) + "</blockquote>"; quote = []; } };
  const flushAll = () => { flushPara(); flushList(); flushQuote(); };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (!line.trim()) { flushAll(); continue; }
    let m;
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) {
      flushAll();
      const level = Math.min(Math.max(m[1].length, 2), 4);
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

// ---------------------------------------------------------------------------
// PWA: service worker + install
// ---------------------------------------------------------------------------
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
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
