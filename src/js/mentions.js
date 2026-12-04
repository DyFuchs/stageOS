import { store } from "./store.js";
import { collab } from "./collab.js";

let popupEl = null;
let activeInput = null;
let activeStart = -1;
let currentItems = [];
let selectedIdx = 0;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function getMentionCandidates(query) {
  const proj = store.getActiveProject();
  const q = (query || "").toLowerCase();
  const out = [];
  const seen = new Set();

  const push = (kind, icon, label, insert, sub = "") => {
    const key = `${kind}:${label}`;
    if (seen.has(key)) return;
    if (q && !label.toLowerCase().includes(q) && !sub.toLowerCase().includes(q)) return;
    seen.add(key);
    out.push({ kind, icon, label, insert, sub });
  };

  // 1. Online members
  push("Membro", "👤", store.session.name, `@${store.session.name}`, "Você");
  for (const p of collab.peers.values()) {
    if (p.user?.name) push("Membro", "🟢", p.user.name, `@${p.user.name}`, "Online na sala");
  }

  if (proj) {
    // 2. CRM Contacts
    (proj.crm || []).forEach(c => push("Contato", "◎", c.name, `@${c.name}`, c.category || "CRM"));
    // 3. Files & Links
    (proj.files || []).forEach(f => push("Arquivo/Link", "⌘", f.name, f.url ? `@[${f.name}](${f.url})` : `@${f.name}`, f.category || "Arquivo"));
    // 4. Tags
    const tagSet = new Set();
    (proj.customTags || []).forEach(c => tagSet.add(c.name));
    (proj.tasks || []).forEach(t => (t.tags || []).forEach(tg => tagSet.add(tg)));
    (proj.finance?.ledger || []).forEach(f => (f.tags || []).forEach(tg => tagSet.add(tg)));
    tagSet.forEach(tg => push("Tag", "🏷", tg, `@#${tg}`, "Tag"));
  }

  return out.slice(0, 10);
}

function hidePopup() {
  if (popupEl) popupEl.style.display = "none";
  activeInput = null;
  activeStart = -1;
  currentItems = [];
}

function insertMention(item) {
  if (!activeInput || activeStart < 0) return;
  const inp = activeInput;
  const pos = inp.selectionStart ?? inp.value.length;
  const before = inp.value.slice(0, activeStart);
  const after = inp.value.slice(pos);
  const text = item.insert + " ";
  inp.value = before + text + after;
  const nextPos = before.length + text.length;
  inp.focus();
  try { inp.setSelectionRange(nextPos, nextPos); } catch {}
  inp.dispatchEvent(new Event("input", { bubbles: true }));
  hidePopup();
}

function renderPopup(inp) {
  if (!popupEl) {
    popupEl = document.createElement("div");
    popupEl.className = "mention-popup glass-strong";
    document.body.appendChild(popupEl);
  }
  if (!currentItems.length) { hidePopup(); return; }

  const rect = inp.getBoundingClientRect();
  popupEl.style.display = "flex";
  popupEl.style.left = `${Math.min(window.innerWidth - 290, Math.max(10, rect.left + 12))}px`;
  const topBelow = rect.bottom + 4;
  popupEl.style.top = topBelow + 220 > window.innerHeight ? `${Math.max(10, rect.top - 224)}px` : `${topBelow}px`;

  popupEl.innerHTML = currentItems.map((it, idx) => `
    <button type="button" class="mention-item ${idx === selectedIdx ? "active" : ""}" data-midx="${idx}">
      <span>${it.icon} <strong>${esc(it.label)}</strong></span>
      <span class="chip" style="font-size:9.5px;">${esc(it.kind)}</span>
    </button>
  `).join("");

  popupEl.querySelectorAll("[data-midx]").forEach(btn => {
    btn.onmousedown = (e) => {
      e.preventDefault();
      insertMention(currentItems[Number(btn.dataset.midx)]);
    };
  });
}

export function initMentionsEngine() {
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (!el || !el.matches?.("[data-mentions]")) return;
    const pos = el.selectionStart ?? el.value.length;
    const slice = el.value.slice(0, pos);
    const match = slice.match(/(^|\s)@([^\s@]{0,24})$/);
    if (!match) { hidePopup(); return; }
    activeInput = el;
    activeStart = pos - match[2].length - 1;
    selectedIdx = 0;
    currentItems = getMentionCandidates(match[2]);
    renderPopup(el);
  });

  document.addEventListener("keydown", (e) => {
    if (!popupEl || popupEl.style.display === "none" || !currentItems.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); selectedIdx = (selectedIdx + 1) % currentItems.length; renderPopup(activeInput); }
    else if (e.key === "ArrowUp") { e.preventDefault(); selectedIdx = (selectedIdx - 1 + currentItems.length) % currentItems.length; renderPopup(activeInput); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); insertMention(currentItems[selectedIdx]); }
    else if (e.key === "Escape") { hidePopup(); }
  });

  document.addEventListener("click", (e) => {
    if (popupEl && !popupEl.contains(e.target) && e.target !== activeInput) hidePopup();
  });
}
