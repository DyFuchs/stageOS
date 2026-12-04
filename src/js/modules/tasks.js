import { store } from "../store.js";
import { collab } from "../collab.js";
import { renderMentionLinks, extractMentionPillsHtml } from "../mentions.js";

let viewMode = "list";
let qSearch = "";
let fPhase = "";
let fPrio = "";
let onlyMine = false;

const MAX_OPEN_WINDOWS = 4;
const taskDrafts = new Map();
// openEditors: array of { key, taskId, projId, isEdit, existingRef, state, el, minimized, z }
const openEditors = [];
let dockMenuOpen = false;
let zCounter = 1610;
let lastUiRef = null;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function prioClass(p) {
  if (p === "Crítica") return "chip-danger";
  if (p === "Alta") return "chip-warn";
  if (p === "Média") return "chip-blue";
  return "chip-purple";
}

function getOwners(t) {
  if (Array.isArray(t.owners) && t.owners.length) return t.owners;
  if (t.owner) return t.owner.split(/[,/]/).map(s => s.trim()).filter(Boolean);
  return [];
}

function getPhases(t) {
  if (Array.isArray(t.phases) && t.phases.length) return t.phases;
  if (t.phase) return [t.phase];
  return [];
}

function getProjectPhases(proj) {
  const set = new Set();
  (proj.tasks || []).forEach(t => getPhases(t).forEach(p => set.add(p)));
  (proj.customTags || []).filter(c => c.type === "phase").forEach(c => set.add(c.name));
  return Array.from(set);
}

function getRoomUsers() {
  const names = new Set([store.session.name]);
  for (const p of collab.peers.values()) {
    if (p.user?.name) names.add(p.user.name);
  }
  return Array.from(names).filter(Boolean);
}

export function getActiveKanbanPreset() {
  const presets = store.state.kanbanPresets || [];
  return presets.find(p => p.id === store.state.activeKanbanPresetId) || presets[0] || {
    id: "kp-fallback",
    name: "Padrão",
    cols: [
      { id: "backlog", label: "Backlog", c1: "#475569", c2: "#334155" },
      { id: "todo", label: "A Fazer", c1: "#38bdf8", c2: "#6366f1" },
      { id: "doing", label: "Em Andamento", c1: "#a855f7", c2: "#ec4899" },
      { id: "review", label: "Revisão", c1: "#f59e0b", c2: "#f97316" },
      { id: "done", label: "Concluído", c1: "#00f0b5", c2: "#22c55e" }
    ]
  };
}

export function applyRemoteCoedit(patch) {
  if (!patch) return;
  const entry = openEditors.find(e => e.state.taskId === patch.taskId);
  if (!entry) return;
  Object.assign(entry.state, patch);
  if (entry.el) {
    if (patch.title !== undefined) { const el = entry.el.querySelector("#feTitle"); if (el && document.activeElement !== el) el.value = patch.title; }
    if (patch.notes !== undefined) { const el = entry.el.querySelector("#feNotes"); if (el && document.activeElement !== el) el.value = patch.notes; }
    if (patch.priority !== undefined) { const el = entry.el.querySelector("#fePrio"); if (el) el.value = patch.priority; }
    if (patch.status !== undefined) { const el = entry.el.querySelector("#feStatus"); if (el) el.value = patch.status; }
  }
  renderTaskDock();
}

function closeEditorEntry(key) {
  const idx = openEditors.findIndex(e => e.key === key);
  if (idx < 0) return;
  const entry = openEditors[idx];
  if (entry.el) entry.el.remove();
  openEditors.splice(idx, 1);
  if (!openEditors.length) collab.broadcastWindowState(null);
  renderTaskDock();
}

export function closeFloatingTaskEditor() {
  while (openEditors.length) {
    const e = openEditors.pop();
    if (e.el) e.el.remove();
  }
  collab.broadcastWindowState(null);
  renderTaskDock();
}

export function renderTaskDock() {
  const root = document.getElementById("taskDockRoot");
  if (!root) return;
  if (!openEditors.length) {
    dockMenuOpen = false;
    root.innerHTML = "";
    return;
  }

  const minCount = openEditors.filter(e => e.minimized).length;

  root.innerHTML = `
    <div class="task-dock-wrap">
      <div class="task-dock-menu glass-strong ${dockMenuOpen ? "open" : ""}" id="taskDockMenu">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="font-family:var(--font-display);font-size:13px;">☑ TAREFAS ABERTAS (${openEditors.length}/${MAX_OPEN_WINDOWS})</strong>
          <span style="font-size:10.5px;color:var(--muted);">${minCount} minimizada(s)</span>
        </div>

        ${openEditors.map((entry, idx) => `
          <div class="task-dock-item" data-tdk="${esc(entry.key)}">
            <div style="display:flex;align-items:center;gap:5px;">
              <span class="mono" style="font-size:10.5px;color:var(--neon-cyan);">${esc(entry.state.taskId)}</span>
              <input type="text" data-td-title="${esc(entry.key)}" value="${esc(entry.state.title)}" placeholder="Título da tarefa...">
              <button class="icon-btn" style="width:22px;height:22px;font-size:10px;" data-td-up="${idx}" ${idx === 0 ? "disabled" : ""} title="Subir ordem">▲</button>
              <button class="icon-btn" style="width:22px;height:22px;font-size:10px;" data-td-dn="${idx}" ${idx === openEditors.length - 1 ? "disabled" : ""} title="Descer ordem">▼</button>
            </div>
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <select data-td-prio="${esc(entry.key)}" style="width:110px;">
                ${["Crítica","Alta","Média","Baixa"].map(p => `<option ${entry.state.priority === p ? "selected" : ""}>${p}</option>`).join("")}
              </select>
              <div style="display:flex;gap:4px;">
                <button class="btn btn-sm ${entry.minimized ? "btn-neon" : ""}" data-td-toggle="${esc(entry.key)}">${entry.minimized ? "↗ Abrir" : "− Minimizar"}</button>
                <button class="btn btn-sm btn-danger" data-td-close="${esc(entry.key)}" title="Fechar janela">✕</button>
              </div>
            </div>
          </div>
        `).join("")}
      </div>

      <button class="task-dock-orb" id="btnTaskDockOrb" title="Gerenciar tarefas abertas/minimizadas (${openEditors.length}/${MAX_OPEN_WINDOWS})">
        ☑
        <span class="task-dock-badge">${openEditors.length}</span>
      </button>
    </div>
  `;

  root.querySelector("#btnTaskDockOrb").onclick = () => {
    dockMenuOpen = !dockMenuOpen;
    renderTaskDock();
  };

  root.querySelectorAll("[data-td-title]").forEach(inp => {
    inp.oninput = (e) => {
      const entry = openEditors.find(x => x.key === inp.dataset.tdTitle);
      if (!entry) return;
      entry.state.title = e.target.value;
      taskDrafts.set(entry.key, structuredClone(entry.state));
      const feT = entry.el?.querySelector("#feTitle");
      if (feT) feT.value = entry.state.title;
      if (entry.existingRef) { entry.existingRef.title = entry.state.title; store.save(true, true); }
    };
  });

  root.querySelectorAll("[data-td-prio]").forEach(sel => {
    sel.onchange = (e) => {
      const entry = openEditors.find(x => x.key === sel.dataset.tdPrio);
      if (!entry) return;
      entry.state.priority = e.target.value;
      taskDrafts.set(entry.key, structuredClone(entry.state));
      const feP = entry.el?.querySelector("#fePrio");
      if (feP) feP.value = entry.state.priority;
      if (entry.existingRef) { entry.existingRef.priority = entry.state.priority; store.save(true, true); }
    };
  });

  root.querySelectorAll("[data-td-up]").forEach(btn => {
    btn.onclick = () => {
      const i = Number(btn.dataset.tdUp);
      if (i > 0) {
        [openEditors[i - 1], openEditors[i]] = [openEditors[i], openEditors[i - 1]];
        renderTaskDock();
      }
    };
  });
  root.querySelectorAll("[data-td-dn]").forEach(btn => {
    btn.onclick = () => {
      const i = Number(btn.dataset.tdDn);
      if (i < openEditors.length - 1) {
        [openEditors[i], openEditors[i + 1]] = [openEditors[i + 1], openEditors[i]];
        renderTaskDock();
      }
    };
  });

  root.querySelectorAll("[data-td-toggle]").forEach(btn => {
    btn.onclick = () => {
      const entry = openEditors.find(x => x.key === btn.dataset.tdToggle);
      if (!entry) return;
      entry.minimized = !entry.minimized;
      entry.el.style.display = entry.minimized ? "none" : "flex";
      if (!entry.minimized) {
        entry.z = ++zCounter;
        entry.el.style.zIndex = String(entry.z);
      }
      renderTaskDock();
    };
  });

  root.querySelectorAll("[data-td-close]").forEach(btn => {
    btn.onclick = () => closeEditorEntry(btn.dataset.tdClose);
  });
}

export function openTaskModal(ui, existing = null) {
  lastUiRef = ui;
  const proj = store.getActiveProject();
  if (!proj) return;

  const isEdit = Boolean(existing);
  const draftKey = isEdit ? `${proj.id}::${existing.id}` : `${proj.id}::__NEW_${Date.now().toString(36)}__`;

  // If already open, restore & bring to front
  const already = openEditors.find(e => e.key === draftKey);
  if (already) {
    already.minimized = false;
    already.el.style.display = "flex";
    already.z = ++zCounter;
    already.el.style.zIndex = String(already.z);
    renderTaskDock();
    return;
  }

  if (openEditors.length >= MAX_OPEN_WINDOWS) {
    ui.toast(`Limite de ${MAX_OPEN_WINDOWS} janelas de tarefas abertas simultaneamente. Feche uma na bolinha ☑.`);
    dockMenuOpen = true;
    renderTaskDock();
    return;
  }

  const savedDraft = taskDrafts.get(draftKey);
  const hasDraft = Boolean(savedDraft);
  const kanbanCols = getActiveKanbanPreset().cols;

  const state = savedDraft ? structuredClone(savedDraft) : {
    taskId: existing?.id || "Nova",
    title: existing?.title || "",
    phases: isEdit ? getPhases(existing) : [],
    priority: existing?.priority || "Média",
    status: existing?.status || (kanbanCols[0]?.id || "todo"),
    dueDate: existing?.dueDate || proj.date || "",
    owners: isEdit ? getOwners(existing) : [],
    tags: [...(existing?.tags || [])],
    notes: existing?.notes || "",
    threads: structuredClone(existing?.threads || [])
  };

  const el = document.createElement("div");
  el.className = "floating-editor";
  const offset = openEditors.length * 26;
  el.style.top = `${72 + offset}px`;
  el.style.right = `${28 + offset}px`;
  const myZ = ++zCounter;
  el.style.zIndex = String(myZ);

  const entry = { key: draftKey, taskId: state.taskId, projId: proj.id, isEdit, existingRef: existing, state, el, minimized: false, z: myZ };
  openEditors.push(entry);

  el.addEventListener("mousedown", () => {
    entry.z = ++zCounter;
    el.style.zIndex = String(entry.z);
  });

  const roomUsers = getRoomUsers();
  const knownPhases = getProjectPhases(proj);

  const syncRemoteAndDraft = () => {
    taskDrafts.set(draftKey, structuredClone(state));
    collab.broadcastWindowState({
      taskId: state.taskId,
      title: state.title,
      priority: state.priority,
      status: state.status,
      phases: state.phases,
      owners: state.owners,
      tags: state.tags,
      notes: state.notes
    });
    renderTaskDock();
  };

  const renderEditor = () => {
    const colsNow = getActiveKanbanPreset().cols;
    const pillsHtml = extractMentionPillsHtml(`${state.title} ${state.notes}`);
    el.innerHTML = `
      <div class="floating-head" id="feDragHandle">
        <h3>
          <span>${isEdit ? `✎ Editar ${esc(existing.id)}` : "+ Nova Tarefa"}</span>
          ${hasDraft ? `<span class="chip chip-warn">Rascunho</span>` : ""}
        </h3>
        <div style="display:flex;gap:5px;align-items:center;">
          <button class="icon-btn" style="width:26px;height:26px;font-size:13px;" id="feMinimize" title="Minimizar para bolinha ☑">−</button>
          <button class="icon-btn" style="width:26px;height:26px;font-size:11px;" id="feClose" title="Fechar (mantém rascunho)">✕</button>
        </div>
      </div>

      <div class="floating-body">
        <div class="field">
          <label>Título da Tarefa (use @ contato/arquivo ou # tag)</label>
          <input type="text" id="feTitle" data-mentions="1" value="${esc(state.title)}" placeholder="Ex: Confirmar rider técnico com @Locadora #Som" data-collab-id="fe-title-${esc(existing?.id || "new")}">
        </div>

        <div class="meta-compact-grid" style="grid-template-columns:repeat(3,minmax(0,1fr));">
          <div class="field"><label>Prioridade</label>
            <select id="fePrio">${["Crítica","Alta","Média","Baixa"].map(p => `<option ${state.priority === p ? "selected" : ""}>${p}</option>`).join("")}</select>
          </div>
          <div class="field"><label>Coluna / Status</label>
            <select id="feStatus">${colsNow.map(c => `<option value="${esc(c.id)}" ${state.status === c.id ? "selected" : ""}>${esc(c.label)}</option>`).join("")}</select>
          </div>
          <div class="field"><label>Prazo</label>
            <input type="date" id="feDate" value="${esc(state.dueDate)}">
          </div>
        </div>

        <!-- Fases como Múltiplas Tags -->
        <div class="field">
          <label>Fases do Evento (Enter ou vírgula)</label>
          <div class="tag-box">
            ${state.phases.map((ph, i) => `<span class="chip chip-blue">◈ ${esc(ph)} <button class="tag-x" data-rm-phase="${i}">✕</button></span>`).join("")}
            <input type="text" id="fePhaseInp" placeholder="Ex: Pré-Produção, Dia do Evento...">
          </div>
          ${knownPhases.length ? `
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;align-items:center;">
              <span style="font-size:10.5px;color:var(--muted);">Cadastradas:</span>
              ${knownPhases.slice(0, 6).map(ph => `<button type="button" class="micro-btn" data-add-phase="${esc(ph)}">+ ${esc(ph)}</button>`).join("")}
            </div>
          ` : ""}
        </div>

        <!-- Multi-Responsáveis -->
        <div class="field">
          <label>Responsáveis (Enter ou vírgula)</label>
          <div class="tag-box">
            ${state.owners.map((o, i) => `<span class="chip chip-cyan">👤 ${esc(o)} <button class="tag-x" data-rm-owner="${i}">✕</button></span>`).join("")}
            <input type="text" id="feOwnerInp" placeholder="Adicionar responsável...">
          </div>
          ${roomUsers.length ? `
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px;align-items:center;">
              <span style="font-size:10.5px;color:var(--muted);">Na sala:</span>
              ${roomUsers.map(u => `<button type="button" class="micro-btn" data-add-room-user="${esc(u)}">+ ${esc(u)}</button>`).join("")}
            </div>
          ` : ""}
        </div>

        <!-- Tags visuais -->
        <div class="field">
          <label>Tags (Enter ou vírgula)</label>
          <div class="tag-box">
            ${state.tags.map((tg, i) => `<span class="chip chip-purple">#${esc(tg)} <button class="tag-x" data-rm-tag="${i}">✕</button></span>`).join("")}
            <input type="text" id="feTagInp" placeholder="Ex: Som, Marketing, Jurídico...">
          </div>
        </div>

        <!-- Descrição grande -->
        <div class="field" style="flex:1;display:flex;flex-direction:column;">
          <label>Descrição & Detalhes (digite @ para contatos/arquivos ou # para tags)</label>
          <textarea id="feNotes" data-mentions="1" style="flex:1;min-height:130px;resize:vertical;line-height:1.6;" placeholder="Escreva os detalhes completos...">${esc(state.notes)}</textarea>
          <div id="feMentionBar" style="display:flex;flex-wrap:wrap;gap:5px;margin-top:6px;">${pillsHtml}</div>
        </div>

        <!-- Comentários & Threads -->
        <div class="field" style="margin-top:6px;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <label style="margin:0;">💬 Comentários & Threads (${(state.threads || []).length})</label>
            <button type="button" class="micro-btn" id="feNewThread">+ Nova Thread</button>
          </div>
          <div id="feThreadsList">
            ${(state.threads || []).map((th, ti) => `
              <div class="thread-box">
                <div style="display:flex;justify-content:space-between;align-items:center;font-size:12px;">
                  <strong>🧵 ${esc(th.title)}</strong>
                  <span style="font-size:10.5px;color:var(--muted);">${(th.messages || []).length} msg</span>
                </div>
                ${(th.messages || []).map(m => `
                  <div class="thread-msg">
                    <div style="font-size:10.5px;color:var(--muted);"><strong style="color:var(--neon-cyan);">${esc(m.author)}</strong> • ${esc(m.ts)}</div>
                    <div>${renderMentionLinks(m.text)}</div>
                  </div>
                `).join("")}
                <div style="display:flex;gap:6px;margin-top:7px;">
                  <input type="text" data-th-inp="${ti}" data-mentions="1" placeholder="Responder (@contato ou #tag)..." style="padding:5px 8px;font-size:12px;">
                  <button type="button" class="btn btn-sm" data-th-send="${ti}">Enviar</button>
                </div>
              </div>
            `).join("") || `<div style="font-size:11.5px;color:var(--muted);">Nenhuma thread ainda.</div>`}
          </div>
        </div>
      </div>

      <div class="floating-foot">
        <div style="display:flex;gap:6px;">
          ${taskDrafts.has(draftKey) ? `<button class="btn btn-sm btn-ghost" id="feDiscardDraft">Descartar Rascunho</button>` : `<span style="font-size:11px;color:var(--muted);">Rascunho automático</span>`}
        </div>
        <div style="display:flex;gap:8px;">
          <button class="btn btn-sm btn-ghost" id="feCancel">Fechar</button>
          <button class="btn btn-sm btn-neon" id="feSave">${isEdit ? "Salvar Alterações" : "Criar Tarefa"}</button>
        </div>
      </div>
    `;

    // Drag
    const head = el.querySelector("#feDragHandle");
    head.onmousedown = (e) => {
      if (e.target.closest("button")) return;
      const rect = el.getBoundingClientRect();
      const offX = e.clientX - rect.left, offY = e.clientY - rect.top;
      el.style.right = "auto";
      const onMove = (ev) => {
        el.style.left = `${Math.max(0, Math.min(window.innerWidth - 120, ev.clientX - offX))}px`;
        el.style.top = `${Math.max(0, Math.min(window.innerHeight - 60, ev.clientY - offY))}px`;
      };
      const onUp = () => { document.removeEventListener("mousemove", onMove); document.removeEventListener("mouseup", onUp); };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    };

    const refreshPills = () => {
      const bar = el.querySelector("#feMentionBar");
      if (bar) bar.innerHTML = extractMentionPillsHtml(`${state.title} ${state.notes}`);
    };

    el.querySelector("#feTitle").oninput = (e) => { state.title = e.target.value; refreshPills(); syncRemoteAndDraft(); };
    el.querySelector("#fePrio").onchange = (e) => { state.priority = e.target.value; syncRemoteAndDraft(); };
    el.querySelector("#feStatus").onchange = (e) => { state.status = e.target.value; syncRemoteAndDraft(); };
    el.querySelector("#feDate").onchange = (e) => { state.dueDate = e.target.value; syncRemoteAndDraft(); };
    el.querySelector("#feNotes").oninput = (e) => { state.notes = e.target.value; refreshPills(); syncRemoteAndDraft(); };

    const addPhase = (val) => {
      val.split(",").map(s => s.trim()).filter(Boolean).forEach(v => { if (!state.phases.includes(v)) state.phases.push(v); });
      syncRemoteAndDraft(); renderEditor();
    };
    const phInp = el.querySelector("#fePhaseInp");
    phInp.onkeydown = (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); if (phInp.value.trim()) addPhase(phInp.value); } };
    el.querySelectorAll("[data-rm-phase]").forEach(b => { b.onclick = () => { state.phases.splice(Number(b.dataset.rmPhase), 1); syncRemoteAndDraft(); renderEditor(); }; });
    el.querySelectorAll("[data-add-phase]").forEach(b => { b.onclick = () => addPhase(b.dataset.addPhase); });

    const addOwner = (val) => {
      val.split(",").map(s => s.trim()).filter(Boolean).forEach(v => { if (!state.owners.includes(v)) state.owners.push(v); });
      syncRemoteAndDraft(); renderEditor();
    };
    const oInp = el.querySelector("#feOwnerInp");
    oInp.onkeydown = (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); if (oInp.value.trim()) addOwner(oInp.value); } };
    el.querySelectorAll("[data-rm-owner]").forEach(b => { b.onclick = () => { state.owners.splice(Number(b.dataset.rmOwner), 1); syncRemoteAndDraft(); renderEditor(); }; });
    el.querySelectorAll("[data-add-room-user]").forEach(b => { b.onclick = () => addOwner(b.dataset.addRoomUser); });

    const addTag = (val) => {
      val.split(",").map(s => s.trim().replace(/^#/, "")).filter(Boolean).forEach(v => { if (!state.tags.includes(v)) state.tags.push(v); });
      syncRemoteAndDraft(); renderEditor();
    };
    const tInp = el.querySelector("#feTagInp");
    tInp.onkeydown = (e) => { if (e.key === "Enter" || e.key === ",") { e.preventDefault(); if (tInp.value.trim()) addTag(tInp.value); } };
    el.querySelectorAll("[data-rm-tag]").forEach(b => { b.onclick = () => { state.tags.splice(Number(b.dataset.rmTag), 1); syncRemoteAndDraft(); renderEditor(); }; });

    el.querySelector("#feNewThread").onclick = () => {
      ui.promptModal("Nova Thread de Comentários", "Assunto da thread", "Ex: Dúvida sobre rider", (title) => {
        state.threads = state.threads || [];
        state.threads.unshift({ id: "TH" + Date.now().toString(36), title, messages: [] });
        syncRemoteAndDraft(); renderEditor();
      });
    };
    el.querySelectorAll("[data-th-send]").forEach(btn => {
      const sendReply = () => {
        const ti = Number(btn.dataset.thSend);
        const inp = el.querySelector(`[data-th-inp="${ti}"]`);
        const txt = inp?.value.trim();
        if (!txt) return;
        state.threads[ti].messages.push({
          author: store.session.name,
          ts: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
          text: txt
        });
        syncRemoteAndDraft(); renderEditor();
      };
      btn.onclick = sendReply;
      const inp = el.querySelector(`[data-th-inp="${btn.dataset.thSend}"]`);
      if (inp) inp.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); sendReply(); } };
    });

    el.querySelector("#feMinimize").onclick = () => {
      entry.minimized = true;
      el.style.display = "none";
      renderTaskDock();
    };
    el.querySelector("#feClose").onclick = () => { taskDrafts.set(draftKey, structuredClone(state)); closeEditorEntry(draftKey); ui.toast("Rascunho guardado."); };
    el.querySelector("#feCancel").onclick = () => { taskDrafts.set(draftKey, structuredClone(state)); closeEditorEntry(draftKey); };
    const disc = el.querySelector("#feDiscardDraft");
    if (disc) disc.onclick = () => { taskDrafts.delete(draftKey); closeEditorEntry(draftKey); ui.toast("Rascunho descartado."); };

    el.querySelector("#feSave").onclick = () => {
      if (phInp.value.trim()) state.phases.push(phInp.value.trim());
      if (oInp.value.trim()) state.owners.push(oInp.value.trim());
      if (tInp.value.trim()) state.tags.push(tInp.value.trim().replace(/^#/, ""));
      const title = state.title.trim();
      if (!title) return ui.toast("Informe o título da tarefa.");
      const phasesUniq = [...new Set(state.phases)];
      const ownersUniq = [...new Set(state.owners)];
      const data = {
        title,
        phases: phasesUniq.length ? phasesUniq : ["Geral"],
        phase: phasesUniq[0] || "Geral",
        priority: state.priority,
        status: state.status,
        done: state.status === "done",
        owners: ownersUniq,
        owner: ownersUniq.join(", "),
        due: state.dueDate || existing?.due || "Contínuo",
        dueDate: state.dueDate || "",
        tags: [...new Set(state.tags)],
        notes: state.notes.trim(),
        threads: state.threads || []
      };
      if (isEdit) Object.assign(existing, data);
      else proj.tasks.unshift({ id: "T" + (proj.tasks.length + 1).toString().padStart(2, "0"), group: "Personalizado", expanded: false, subtasks: [], ...data });
      taskDrafts.delete(draftKey);
      closeEditorEntry(draftKey);
      store.save(true);
      ui.toast(isEdit ? "Tarefa atualizada!" : "Tarefa criada!");
    };
  };

  document.body.appendChild(el);
  syncRemoteAndDraft();
  renderEditor();
  renderTaskDock();
}

function openKanbanManagerModal(ui) {
  const renderBody = (body) => {
    const presets = store.state.kanbanPresets || [];
    const active = getActiveKanbanPreset();

    body.innerHTML = `
      <div class="grid-2" style="align-items:end;">
        <div class="field">
          <label>Preset / Perfil de Kanban Ativo</label>
          <select id="kmPresetSel">
            ${presets.map(p => `<option value="${esc(p.id)}" ${p.id === active.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
          </select>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;padding-bottom:2px;">
          <button type="button" class="btn btn-sm btn-neon" id="kmNewPreset">+ Novo Preset</button>
          ${presets.length > 1 ? `<button type="button" class="btn btn-sm btn-danger" id="kmDelPreset">Excluir Preset</button>` : ""}
        </div>
      </div>

      <div class="field">
        <label>Nome deste Preset</label>
        <input type="text" id="kmPresetName" value="${esc(active.name)}">
      </div>

      <div class="section-micro" style="margin-top:4px;">
        <span>COLUNAS & GRADIENTES (${active.cols.length})</span>
        <button type="button" class="micro-btn" id="kmAddCol">+ Nova Coluna</button>
      </div>

      <div style="display:flex;flex-direction:column;gap:8px;">
        ${active.cols.map((col, idx) => `
          <div style="display:grid;grid-template-columns:1fr auto auto auto auto auto;gap:6px;align-items:center;padding:8px;border-radius:10px;border:1px solid var(--border);background:linear-gradient(90deg,${col.c1}22,${col.c2}22);">
            <input type="text" data-kc-lbl="${idx}" value="${esc(col.label)}" placeholder="Nome da coluna">
            <input type="color" data-kc-c1="${idx}" value="${esc(col.c1 || "#38bdf8")}" style="width:32px;height:30px;padding:1px;" title="Cor inicial do gradiente">
            <input type="color" data-kc-c2="${idx}" value="${esc(col.c2 || "#a855f7")}" style="width:32px;height:30px;padding:1px;" title="Cor final do gradiente">
            <button type="button" class="icon-btn" style="width:26px;height:26px;font-size:10px;" data-kc-up="${idx}" ${idx === 0 ? "disabled" : ""}>▲</button>
            <button type="button" class="icon-btn" style="width:26px;height:26px;font-size:10px;" data-kc-dn="${idx}" ${idx === active.cols.length - 1 ? "disabled" : ""}>▼</button>
            <button type="button" class="icon-btn" style="width:26px;height:26px;font-size:10px;" data-kc-del="${idx}" ${active.cols.length <= 1 ? "disabled" : ""}>✕</button>
          </div>
        `).join("")}
      </div>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:8px;">
        <button type="button" class="btn btn-neon" id="kmDone">Concluir</button>
      </div>
    `;

    body.querySelector("#kmPresetSel").onchange = (e) => {
      store.state.activeKanbanPresetId = e.target.value;
      store.save(false);
      renderBody(body);
    };
    body.querySelector("#kmPresetName").oninput = (e) => {
      active.name = e.target.value;
      store.save(false, true);
    };
    body.querySelector("#kmNewPreset").onclick = () => {
      const id = "kp-" + Date.now().toString(36);
      presets.push({
        id,
        name: `Kanban Custom ${presets.length + 1}`,
        cols: structuredClone(active.cols)
      });
      store.state.activeKanbanPresetId = id;
      store.save(false);
      renderBody(body);
    };
    const delP = body.querySelector("#kmDelPreset");
    if (delP) {
      delP.onclick = () => {
        store.state.kanbanPresets = presets.filter(p => p.id !== active.id);
        store.state.activeKanbanPresetId = store.state.kanbanPresets[0].id;
        store.save(false);
        renderBody(body);
      };
    }
    body.querySelector("#kmAddCol").onclick = () => {
      active.cols.push({
        id: "col-" + Date.now().toString(36),
        label: "Nova Coluna",
        c1: "#00f0b5",
        c2: "#38bdf8"
      });
      store.save(false);
      renderBody(body);
    };
    body.querySelectorAll("[data-kc-lbl]").forEach(inp => {
      inp.oninput = (e) => { active.cols[Number(inp.dataset.kcLbl)].label = e.target.value; store.save(false, true); };
    });
    body.querySelectorAll("[data-kc-c1]").forEach(inp => {
      inp.oninput = (e) => { active.cols[Number(inp.dataset.kcC1)].c1 = e.target.value; store.save(false, true); renderBody(body); };
    });
    body.querySelectorAll("[data-kc-c2]").forEach(inp => {
      inp.oninput = (e) => { active.cols[Number(inp.dataset.kcC2)].c2 = e.target.value; store.save(false, true); renderBody(body); };
    });
    body.querySelectorAll("[data-kc-up]").forEach(btn => {
      btn.onclick = () => {
        const i = Number(btn.dataset.kcUp);
        if (i > 0) { [active.cols[i - 1], active.cols[i]] = [active.cols[i], active.cols[i - 1]]; store.save(false); renderBody(body); }
      };
    });
    body.querySelectorAll("[data-kc-dn]").forEach(btn => {
      btn.onclick = () => {
        const i = Number(btn.dataset.kcDn);
        if (i < active.cols.length - 1) { [active.cols[i], active.cols[i + 1]] = [active.cols[i + 1], active.cols[i]]; store.save(false); renderBody(body); }
      };
    });
    body.querySelectorAll("[data-kc-del]").forEach(btn => {
      btn.onclick = () => {
        active.cols.splice(Number(btn.dataset.kcDel), 1);
        store.save(false);
        renderBody(body);
      };
    });
    body.querySelector("#kmDone").onclick = () => {
      store.save(false);
      ui.closeModal();
      ui.toast("Kanban atualizado!");
    };
  };

  ui.openModal("⚙ Gerenciar Colunas & Presets do Kanban", "", renderBody);
}

function getFiltered(proj) {
  const myName = (store.session.name || "").toLowerCase();
  return proj.tasks.filter(t => {
    const phases = getPhases(t);
    if (fPhase && !phases.includes(fPhase)) return false;
    if (fPrio && t.priority !== fPrio) return false;
    if (onlyMine) {
      const owners = getOwners(t).map(o => o.toLowerCase());
      if (!owners.some(o => o === myName || o.includes(myName))) return false;
    }
    if (qSearch) {
      const hay = `${t.id} ${t.title} ${getOwners(t).join(" ")} ${phases.join(" ")} ${(t.tags || []).join(" ")} ${t.notes}`.toLowerCase();
      if (!hay.includes(qSearch.toLowerCase())) return false;
    }
    return true;
  });
}

export function renderTasks(root, ui) {
  lastUiRef = ui;
  const proj = store.getActiveProject();
  const phases = getProjectPhases(proj);
  const doneCount = proj.tasks.filter(t => t.done || t.status === "done").length;
  const pct = proj.tasks.length ? Math.round((doneCount / proj.tasks.length) * 100) : 0;
  const presets = store.state.kanbanPresets || [];
  const activePreset = getActiveKanbanPreset();

  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Total de Ações</div><div class="kpi-val">${proj.tasks.length}</div><div class="kpi-sub" id="tShownSub"></div></div>
      <div class="kpi"><div class="kpi-label">Concluídas</div><div class="kpi-val c-cyan">${doneCount} (${pct}%)</div><div class="kpi-sub">Progresso do evento</div></div>
      <div class="kpi"><div class="kpi-label">Críticas Pendentes</div><div class="kpi-val c-danger">${proj.tasks.filter(t => t.priority === "Crítica" && !t.done).length}</div><div class="kpi-sub">Prioridade máxima</div></div>
      <div class="kpi"><div class="kpi-label">Em Andamento</div><div class="kpi-val c-purple">${proj.tasks.filter(t => t.status === "doing").length}</div><div class="kpi-sub">No Kanban</div></div>
    </div>

    <div class="toolbar">
      <div class="toolbar-group">
        <div class="seg-control">
          <button class="seg-btn ${viewMode === "list" ? "active" : ""}" id="btnViewList" data-collab-id="tasks-view-list">☰ Lista</button>
          <button class="seg-btn ${viewMode === "kanban" ? "active" : ""}" id="btnViewKanban" data-collab-id="tasks-view-kanban">▥ Kanban</button>
        </div>
        <input type="text" id="tSearch" value="${esc(qSearch)}" placeholder="Buscar tarefa, responsável, fase, tag..." style="width:205px;" data-collab-id="tasks-search">
        <select id="tPhase" style="width:170px;" data-collab-id="tasks-filter-phase">
          <option value="">Todas as Fases</option>
          ${phases.map(p => `<option value="${esc(p)}" ${fPhase === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
        </select>
        <select id="tPrio" style="width:120px;" data-collab-id="tasks-filter-prio">
          <option value="">Prioridade</option>
          ${["Crítica", "Alta", "Média", "Baixa"].map(p => `<option value="${p}" ${fPrio === p ? "selected" : ""}>${p}</option>`).join("")}
        </select>
        <label class="btn btn-sm ${onlyMine ? "btn-neon" : "btn-ghost"}" style="cursor:pointer;">
          <input type="checkbox" id="chkOnlyMine" ${onlyMine ? "checked" : ""} style="display:none;"> 👤 Minhas
        </label>
      </div>

      ${viewMode === "kanban" ? `
        <div class="toolbar-group">
          <select id="tKanbanPreset" style="width:190px;" title="Preset de colunas do Kanban">
            ${presets.map(p => `<option value="${esc(p.id)}" ${p.id === activePreset.id ? "selected" : ""}>▥ ${esc(p.name)}</option>`).join("")}
          </select>
          <button class="btn btn-sm" id="btnManageKanban">⚙ Colunas & Cores</button>
        </div>
      ` : ""}
    </div>

    <div id="tasksViewport"></div>
  `;

  const vp = root.querySelector("#tasksViewport");
  const updateViewport = () => {
    const filtered = getFiltered(proj);
    const sub = root.querySelector("#tShownSub");
    if (sub) sub.textContent = `${filtered.length} exibida(s)`;
    if (viewMode === "list") renderListView(vp, proj, filtered, ui);
    else renderKanbanView(vp, proj, filtered, ui);
  };

  root.querySelector("#btnViewList").onclick = () => { viewMode = "list"; renderTasks(root, ui); };
  root.querySelector("#btnViewKanban").onclick = () => { viewMode = "kanban"; renderTasks(root, ui); };
  root.querySelector("#tSearch").oninput = (e) => { qSearch = e.target.value; updateViewport(); };
  root.querySelector("#tPhase").onchange = (e) => { fPhase = e.target.value; updateViewport(); };
  root.querySelector("#tPrio").onchange = (e) => { fPrio = e.target.value; updateViewport(); };
  root.querySelector("#chkOnlyMine").onchange = (e) => { onlyMine = e.target.checked; renderTasks(root, ui); };

  const kpSel = root.querySelector("#tKanbanPreset");
  if (kpSel) kpSel.onchange = (e) => { store.state.activeKanbanPresetId = e.target.value; store.save(false); };
  const btnKm = root.querySelector("#btnManageKanban");
  if (btnKm) btnKm.onclick = () => openKanbanManagerModal(ui);

  updateViewport();
  renderTaskDock();
}

function renderListView(container, proj, tasks, ui) {
  if (!tasks.length) {
    container.innerHTML = `<div class="card" style="text-align:center;color:var(--muted);">Nenhuma tarefa cadastrada ou correspondente ao filtro.</div>`;
    return;
  }

  container.innerHTML = tasks.map(t => {
    const subs = t.subtasks || [];
    const owners = getOwners(t);
    const phases = getPhases(t);
    const subHtml = t.expanded ? `
      <div class="subtask-layer-1">
        ${t.notes ? `<div style="font-size:12px;color:var(--muted);margin-bottom:8px;">${renderMentionLinks(t.notes)}</div>` : ""}
        ${subs.map(s1 => {
          const s2s = s1.subtasks || [];
          return `
            <div style="margin-bottom:4px;">
              <div class="sub-row" data-collab-id="sub1-${esc(s1.id)}">
                <button class="spoiler-btn ${s1.expanded ? "open" : ""}" data-act="toggle-s1" data-tid="${esc(t.id)}" data-s1="${esc(s1.id)}">▸</button>
                <input type="checkbox" ${s1.done ? "checked" : ""} data-act="chk-s1" data-tid="${esc(t.id)}" data-s1="${esc(s1.id)}">
                <span style="flex:1;${s1.done ? "text-decoration:line-through;opacity:0.55;" : ""}">${esc(s1.title)}</span>
                <span class="mono" style="font-size:11px;color:var(--muted);">${s2s.length} sub</span>
                <button class="micro-btn" data-act="add-s2" data-tid="${esc(t.id)}" data-s1="${esc(s1.id)}">+ Sub-nível 2</button>
                <button class="icon-btn" style="width:24px;height:24px;font-size:11px;" data-act="del-s1" data-tid="${esc(t.id)}" data-s1="${esc(s1.id)}">✕</button>
              </div>
              ${s1.expanded ? `
                <div class="subtask-layer-2">
                  ${s2s.length ? s2s.map(s2 => `
                    <div class="sub-row" data-collab-id="sub2-${esc(s2.id)}">
                      <input type="checkbox" ${s2.done ? "checked" : ""} data-act="chk-s2" data-tid="${esc(t.id)}" data-s1="${esc(s1.id)}" data-s2="${esc(s2.id)}">
                      <span style="flex:1;font-size:12.5px;${s2.done ? "text-decoration:line-through;opacity:0.55;" : ""}">${esc(s2.title)}</span>
                      <button class="icon-btn" style="width:22px;height:22px;font-size:10px;" data-act="del-s2" data-tid="${esc(t.id)}" data-s1="${esc(s1.id)}" data-s2="${esc(s2.id)}">✕</button>
                    </div>
                  `).join("") : `<div style="font-size:11.5px;color:var(--muted);padding:3px 4px;">Sem itens no nível 2.</div>`}
                </div>
              ` : ""}
            </div>
          `;
        }).join("")}
        <button class="btn btn-sm btn-ghost" style="margin-top:6px;" data-act="add-s1" data-tid="${esc(t.id)}">+ Adicionar Sub-tarefa (Nível 1)</button>
      </div>
    ` : "";

    return `
      <div class="task-item ${t.done ? "task-done" : ""}" data-collab-id="task-${esc(t.id)}">
        <div class="task-row">
          <button class="spoiler-btn ${t.expanded ? "open" : ""}" data-act="toggle-t" data-tid="${esc(t.id)}">▸</button>
          <input type="checkbox" ${t.done ? "checked" : ""} data-act="chk-t" data-tid="${esc(t.id)}">
          <span class="mono" style="font-size:11px;color:var(--muted);">${esc(t.id)}</span>
          <span class="task-title" data-act="edit-t" data-tid="${esc(t.id)}" title="Clique para editar">${renderMentionLinks(t.title)}</span>
          ${phases.slice(0, 1).map(ph => `<span class="chip chip-blue">${esc(ph)}</span>`).join("")}
          ${owners.slice(0, 2).map(o => `<span class="chip chip-cyan">👤 ${esc(o)}</span>`).join("")}
          <span class="chip ${prioClass(t.priority)}">${esc(t.priority)}</span>
          <span class="chip">${esc(t.due || "—")}</span>
          ${subs.length ? `<span class="chip">${subs.filter(x => x.done).length}/${subs.length} sub</span>` : ""}
          <button class="icon-btn" style="width:26px;height:26px;font-size:11px;" data-act="edit-t" data-tid="${esc(t.id)}" title="Editar">✎</button>
          <button class="icon-btn" style="width:26px;height:26px;font-size:11px;" data-act="del-t" data-tid="${esc(t.id)}" title="Remover">🗑</button>
        </div>
        ${subHtml}
      </div>
    `;
  }).join("");

  container.onclick = (e) => {
    if (e.target.closest(".mention-link")) return;
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const act = btn.dataset.act;
    const t = proj.tasks.find(x => x.id === btn.dataset.tid);
    if (!t) return;

    if (act === "toggle-t") { t.expanded = !t.expanded; store.save(false); }
    else if (act === "edit-t") { openTaskModal(ui, t); }
    else if (act === "chk-t") { t.done = btn.checked; t.status = t.done ? "done" : "todo"; store.save(true); }
    else if (act === "del-t") {
      ui.confirmModal("Remover tarefa?", `Deseja excluir "${t.title}"?`, () => {
        proj.tasks = proj.tasks.filter(x => x.id !== t.id);
        store.save(true);
        ui.toast("Tarefa removida.");
      });
    } else if (act === "add-s1") {
      ui.promptModal("Nova Sub-tarefa (Nível 1)", "Descrição da sub-tarefa", "Ex: Enviar contrato para assinatura", (txt) => {
        t.subtasks = t.subtasks || [];
        t.subtasks.push({ id: `${t.id}-S${Date.now().toString(36)}`, title: txt, done: false, expanded: false, subtasks: [] });
        t.expanded = true;
        store.save(true);
        ui.toast("Sub-tarefa adicionada!");
      });
    } else if (act === "toggle-s1") {
      const s1 = t.subtasks.find(x => x.id === btn.dataset.s1);
      if (s1) { s1.expanded = !s1.expanded; store.save(false); }
    } else if (act === "chk-s1") {
      const s1 = t.subtasks.find(x => x.id === btn.dataset.s1);
      if (s1) { s1.done = btn.checked; store.save(true); }
    } else if (act === "del-s1") {
      t.subtasks = t.subtasks.filter(x => x.id !== btn.dataset.s1);
      store.save(true);
    } else if (act === "add-s2") {
      const s1 = t.subtasks.find(x => x.id === btn.dataset.s1);
      if (!s1) return;
      ui.promptModal("Nova Sub-tarefa (Nível 2)", "Item da sub-camada 2", "Ex: Conferir dados bancários", (txt) => {
        s1.subtasks = s1.subtasks || [];
        s1.subtasks.push({ id: `${s1.id}-${Date.now().toString(36)}`, title: txt, done: false });
        s1.expanded = true;
        store.save(true);
        ui.toast("Sub-item nível 2 adicionado!");
      });
    } else if (act === "chk-s2") {
      const s1 = t.subtasks.find(x => x.id === btn.dataset.s1);
      const s2 = s1?.subtasks.find(x => x.id === btn.dataset.s2);
      if (s2) { s2.done = btn.checked; store.save(true); }
    } else if (act === "del-s2") {
      const s1 = t.subtasks.find(x => x.id === btn.dataset.s1);
      if (s1) { s1.subtasks = s1.subtasks.filter(x => x.id !== btn.dataset.s2); store.save(true); }
    }
  };
}

function renderKanbanView(container, proj, tasks, ui) {
  const preset = getActiveKanbanPreset();
  const cols = preset.cols;
  const colIds = new Set(cols.map(c => c.id));
  const fallbackColId = cols[0]?.id || "todo";

  container.innerHTML = `
    <div class="kanban-board" style="grid-template-columns:repeat(${cols.length}, minmax(245px, 1fr));">
      ${cols.map(col => {
        const colTasks = tasks.filter(t => {
          const st = t.done ? (colIds.has("done") ? "done" : cols[cols.length - 1].id) : (t.status || fallbackColId);
          return (colIds.has(st) ? st : fallbackColId) === col.id;
        });
        const c1 = col.c1 || "#38bdf8";
        const c2 = col.c2 || "#a855f7";
        return `
          <div class="kanban-col" data-col="${esc(col.id)}" data-collab-id="kanban-col-${esc(col.id)}"
               style="border-color:${c1}55;background:linear-gradient(180deg, ${c1}14, ${c2}0a 60%, var(--glass));">
            <div class="kanban-col-head kanban-col-head-grad" style="background:linear-gradient(135deg, ${c1}, ${c2});">
              <span>${esc(col.label)}</span>
              <span class="chip" style="background:rgba(0,0,0,0.32);color:#fff;border-color:rgba(255,255,255,0.28);">${colTasks.length}</span>
            </div>
            <div class="kanban-cards">
              ${colTasks.map(t => {
                const owners = getOwners(t);
                const phases = getPhases(t);
                return `
                  <div class="kanban-card" draggable="true" data-tid="${esc(t.id)}" data-collab-id="kcard-${esc(t.id)}">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:6px;">
                      <span class="mono" style="font-size:10.5px;color:var(--muted);">${esc(t.id)}</span>
                      <div style="display:flex;align-items:center;gap:4px;">
                        <span class="chip ${prioClass(t.priority)}">${esc(t.priority)}</span>
                        <button class="icon-btn" style="width:22px;height:22px;font-size:10px;" data-kedit="${esc(t.id)}" title="Editar tarefa">✎</button>
                      </div>
                    </div>
                    <div style="font-weight:600;font-size:13px;margin-bottom:8px;">${renderMentionLinks(t.title)}</div>
                    <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;">
                      ${phases.slice(0, 2).map(ph => `<span class="chip chip-blue" style="font-size:9.5px;">◈ ${esc(ph)}</span>`).join("")}
                      ${owners.map(o => `<span class="chip chip-cyan" style="font-size:9.5px;">👤 ${esc(o)}</span>`).join("")}
                      ${(t.tags || []).slice(0, 3).map(tg => `<button type="button" class="mention-link is-tag" style="font-size:9.5px;" data-mlink-kind="tag" data-mlink-val="${esc(tg)}">#${esc(tg)}</button>`).join("")}
                    </div>
                    <div style="font-size:11px;color:var(--muted);">
                      ${t.due ? `<span>📅 ${esc(t.due)}</span>` : ""}
                    </div>
                  </div>
                `;
              }).join("")}
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;

  let draggedId = null;
  container.querySelectorAll("[data-kedit]").forEach(btn => {
    btn.onclick = (e) => { e.stopPropagation(); const t = proj.tasks.find(x => x.id === btn.dataset.kedit); if (t) openTaskModal(ui, t); };
  });
  container.querySelectorAll(".kanban-card").forEach(card => {
    card.addEventListener("dragstart", () => { draggedId = card.dataset.tid; card.style.opacity = "0.5"; });
    card.addEventListener("dragend", () => { card.style.opacity = "1"; });
    card.addEventListener("dblclick", () => { const t = proj.tasks.find(x => x.id === card.dataset.tid); if (t) openTaskModal(ui, t); });
  });
  container.querySelectorAll(".kanban-col").forEach(col => {
    col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("drag-over"); });
    col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
    col.addEventListener("drop", (e) => {
      e.preventDefault();
      col.classList.remove("drag-over");
      if (!draggedId) return;
      const t = proj.tasks.find(x => x.id === draggedId);
      if (t) { t.status = col.dataset.col; t.done = (t.status === "done"); store.save(true); }
    });
  });
}
