import { store } from "./store.js";
import { collab } from "./collab.js";
import { focusTagInManager } from "./modules/tags.js";

let popupEl = null;
let actionPopoverEl = null;
let activeInput = null;
let activeStart = -1;
let activeTrigger = "@"; // "@" or "#"
let currentItems = [];
let selectedIdx = 0;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function shortLabel(name) {
  const clean = String(name || "").trim();
  if (clean.length <= 18) return clean;
  return clean.slice(0, 17).trim() + "…";
}

function getAtCandidates(query) {
  const proj = store.getActiveProject();
  const q = (query || "").toLowerCase();
  const out = [];
  const seen = new Set();

  const push = (kind, icon, label, sub = "") => {
    const short = shortLabel(label);
    const key = `${kind}:${label}`;
    if (seen.has(key)) return;
    if (q && !label.toLowerCase().includes(q) && !sub.toLowerCase().includes(q)) return;
    seen.add(key);
    out.push({ kind, icon, label, insert: `@${short}`, sub });
  };

  // 1. Online members (NO tags here!)
  push("Membro", "👤", store.session.name, "Você");
  for (const p of collab.peers.values()) {
    if (p.user?.name) push("Membro", "🟢", p.user.name, "Online na sala");
  }

  if (proj) {
    // 2. CRM Contacts
    (proj.crm || []).forEach(c => push("Contato", "◎", c.name, c.category || "CRM"));
    // 3. Files & Links
    (proj.files || []).forEach(f => push("Arquivo", "⌘", f.name, f.category || "Arquivo/Link"));
  }

  return out.slice(0, 10);
}

function getHashCandidates(query) {
  const proj = store.getActiveProject();
  const q = (query || "").toLowerCase();
  const out = [];
  const seen = new Set();

  const push = (kind, icon, label) => {
    const clean = String(label || "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    if (q && !key.includes(q)) return;
    seen.add(key);
    out.push({ kind, icon, label: clean, insert: `#${clean}`, sub: kind });
  };

  if (proj) {
    (proj.customTags || []).forEach(c => push(c.type === "phase" ? "Fase" : "Tag", "🏷", c.name));
    (proj.tasks || []).forEach(t => {
      (t.tags || []).forEach(tg => push("Tag", "🏷", tg));
      (t.phases || []).forEach(ph => push("Fase", "◈", ph));
    });
    (proj.finance?.ledger || []).forEach(f => (f.tags || []).forEach(tg => push("Tag", "🏷", tg)));
    (proj.crm || []).forEach(c => (c.tags || []).forEach(tg => push("Tag", "🏷", tg)));
  }

  return out.slice(0, 10);
}

function hidePopup() {
  if (popupEl) popupEl.style.display = "none";
  activeInput = null;
  activeStart = -1;
  currentItems = [];
}

function hideActionPopover() {
  if (actionPopoverEl) { actionPopoverEl.remove(); actionPopoverEl = null; }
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

/**
 * Converts @Mentions and #Tags in plain text into clickable short pill links.
 */
export function renderMentionLinks(raw) {
  let s = esc(raw);
  // #Tag -> clickable tag link
  s = s.replace(/(^|\s)#([^\s#@,;:.!?()[\]{}<>]+)/g, (_m, pre, tag) =>
    `${pre}<button type="button" class="mention-link is-tag" data-mlink-kind="tag" data-mlink-val="${esc(tag)}">#${esc(shortLabel(tag))}</button>`
  );
  // @Mention -> clickable mention link
  s = s.replace(/(^|\s)@([^\s#@,;:.!?()[\]{}<>]+)/g, (_m, pre, name) =>
    `${pre}<button type="button" class="mention-link is-at" data-mlink-kind="at" data-mlink-val="${esc(name)}">@${esc(shortLabel(name))}</button>`
  );
  return s;
}

/**
 * Extracts clickable pill links from a text string (useful below editable textareas).
 */
export function extractMentionPillsHtml(text) {
  const str = String(text || "");
  const pills = [];
  const seen = new Set();
  for (const m of str.matchAll(/(?:^|\s)#([^\s#@,;:.!?()[\]{}<>]+)/g)) {
    const v = m[1];
    if (!seen.has("tag:" + v)) {
      seen.add("tag:" + v);
      pills.push(`<button type="button" class="mention-link is-tag" data-mlink-kind="tag" data-mlink-val="${esc(v)}">#${esc(shortLabel(v))}</button>`);
    }
  }
  for (const m of str.matchAll(/(?:^|\s)@([^\s#@,;:.!?()[\]{}<>]+)/g)) {
    const v = m[1];
    if (!seen.has("at:" + v)) {
      seen.add("at:" + v);
      pills.push(`<button type="button" class="mention-link is-at" data-mlink-kind="at" data-mlink-val="${esc(v)}">@${esc(shortLabel(v))}</button>`);
    }
  }
  return pills.join(" ");
}

function openMentionActionPopover(btn) {
  hideActionPopover();
  const kind = btn.dataset.mlinkKind;
  const val = btn.dataset.mlinkVal || "";
  const rect = btn.getBoundingClientRect();
  const proj = store.getActiveProject();

  actionPopoverEl = document.createElement("div");
  actionPopoverEl.className = "peer-action-menu glass-strong";
  actionPopoverEl.style.top = `${Math.min(window.innerHeight - 130, rect.bottom + 6)}px`;
  actionPopoverEl.style.left = `${Math.max(10, Math.min(window.innerWidth - 240, rect.left))}px`;

  if (kind === "tag") {
    actionPopoverEl.innerHTML = `
      <div style="font-size:12px;font-weight:700;padding:2px 6px;border-bottom:1px solid var(--border);margin-bottom:3px;">🏷 #${esc(val)}</div>
      <button type="button" class="btn btn-sm btn-neon" id="mlGoTags">🏷 Ver onde está marcada (Tags)</button>
      <button type="button" class="btn btn-sm" id="mlCopy">📋 Copiar #${esc(val)}</button>
    `;
    document.body.appendChild(actionPopoverEl);
    actionPopoverEl.querySelector("#mlGoTags").onclick = () => {
      hideActionPopover();
      focusTagInManager(val);
    };
    actionPopoverEl.querySelector("#mlCopy").onclick = () => {
      navigator.clipboard?.writeText(`#${val}`);
      hideActionPopover();
    };
  } else {
    const cleanVal = val.replace(/…$/, "").toLowerCase();
    const matchedFile = proj?.files?.find(f => f.name.toLowerCase().startsWith(cleanVal));
    const matchedCrm = proj?.crm?.find(c => c.name.toLowerCase().startsWith(cleanVal));

    actionPopoverEl.innerHTML = `
      <div style="font-size:12px;font-weight:700;padding:2px 6px;border-bottom:1px solid var(--border);margin-bottom:3px;">@ ${esc(val)}</div>
      ${matchedFile?.url ? `<button type="button" class="btn btn-sm btn-neon" id="mlOpenFile">↗ Abrir Link do Arquivo</button>` : ""}
      ${matchedCrm ? `<button type="button" class="btn btn-sm btn-neon" id="mlGoCrm">◎ Ver Contato no CRM</button>` : ""}
      <button type="button" class="btn btn-sm" id="mlGoTagsAt">🏷 Buscar em Gerenciar Tags</button>
    `;
    document.body.appendChild(actionPopoverEl);

    const fBtn = actionPopoverEl.querySelector("#mlOpenFile");
    if (fBtn) fBtn.onclick = () => {
      hideActionPopover();
      if (window.electronAPI?.openExternal) window.electronAPI.openExternal(matchedFile.url);
      else window.open(matchedFile.url, "_blank");
    };
    const cBtn = actionPopoverEl.querySelector("#mlGoCrm");
    if (cBtn) cBtn.onclick = () => {
      hideActionPopover();
      store.state.activeModule = "crm";
      store.save(false);
    };
    actionPopoverEl.querySelector("#mlGoTagsAt").onclick = () => {
      hideActionPopover();
      focusTagInManager(val.replace(/…$/, ""));
    };
  }
}

export function initMentionsEngine() {
  document.addEventListener("input", (e) => {
    const el = e.target;
    if (!el || !el.matches?.("[data-mentions]")) return;
    const pos = el.selectionStart ?? el.value.length;
    const slice = el.value.slice(0, pos);
    const match = slice.match(/(^|\s)([@#])([^\s@#]{0,24})$/);
    if (!match) { hidePopup(); return; }
    activeInput = el;
    activeTrigger = match[2];
    activeStart = pos - match[3].length - 1;
    selectedIdx = 0;
    currentItems = activeTrigger === "#" ? getHashCandidates(match[3]) : getAtCandidates(match[3]);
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
    const linkBtn = e.target.closest?.(".mention-link");
    if (linkBtn) {
      e.stopPropagation();
      openMentionActionPopover(linkBtn);
      return;
    }
    if (popupEl && !popupEl.contains(e.target) && e.target !== activeInput) hidePopup();
    if (actionPopoverEl && !actionPopoverEl.contains(e.target)) hideActionPopover();
  });
}
