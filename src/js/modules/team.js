import { store } from "../store.js";
import { collab } from "../collab.js";

let teamSubTab = "summary"; // "summary" | "chat" | "board"
let activeChatId = "grp-geral";
const unlockedGroups = new Set(["grp-geral"]);
let connectFromNodeId = null;
let boardCam = { x: 60, y: 40, scale: 1 };

// Phase 3: Multi-select state for Team Chat
let teamChatMultiSelect = { selectedTeamMsgIds: new Set(), mode: false };

export function openDirectChatWith(targetName) {
  const proj = store.getActiveProject();
  if (!proj || !targetName) return;
  const team = ensureTeam(proj);
  const pair = [store.session.name, targetName].sort();
  let dm = team.chats.find(c => c.type === "dm" && c.members?.length === 2 && c.members[0] === pair[0] && c.members[1] === pair[1]);
  if (!dm) {
    dm = { id: "dm-" + Date.now().toString(36), name: `DM: ${pair[0]} ↔ ${pair[1]}`, type: "dm", password: "", admins: pair, members: pair, messages: [] };
    team.chats.push(dm);
  }
  activeChatId = dm.id;
  unlockedGroups.add(dm.id);
  teamSubTab = "chat";
  store.state.activeModule = "team";
  store.save(true);
}

const STICKY_COLORS = [
  { name: "Amarelo", bg: "#fef08a" },
  { name: "Menta",   bg: "#a7f3d0" },
  { name: "Rosa",    bg: "#fbcfe8" },
  { name: "Azul",    bg: "#bae6fd" },
  { name: "Lavanda", bg: "#ddd6fe" },
  { name: "Pêssego", bg: "#fed7aa" }
];

const STICKY_FONTS = [
  { id: "sans", label: "Inter (Limpa)", css: "var(--font-sans)" },
  { id: "mono", label: "Mono (Técnica)", css: "var(--font-mono)" },
  { id: "serif", label: "Serif (Editorial)", css: "Georgia, serif" },
  { id: "hand", label: "Manuscrita", css: "'Comic Sans MS', 'Segoe Print', cursive" }
];

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function ensureTeam(proj) {
  if (!proj.team) {
    proj.team = {
      activities: [],
      chats: [
        { id: "grp-geral", name: "Geral da Produção", type: "group", password: "", admins: [store.session.name], members: [], messages: [] }
      ],
      board: { nodes: [], edges: [] }
    };
  }
  if (!Array.isArray(proj.team.activities)) proj.team.activities = [];
  if (!Array.isArray(proj.team.chats) || !proj.team.chats.length) {
    proj.team.chats = [{ id: "grp-geral", name: "Geral da Produção", type: "group", password: "", admins: [store.session.name], members: [], messages: [] }];
  }
  if (!proj.team.board) proj.team.board = { nodes: [], edges: [] };
  if (!Array.isArray(proj.team.board.nodes)) proj.team.board.nodes = [];
  if (!Array.isArray(proj.team.board.edges)) proj.team.board.edges = [];
  return proj.team;
}

export function logTeamActivity(text) {
  const proj = store.getActiveProject();
  if (!proj) return;
  const team = ensureTeam(proj);
  team.activities.unshift({
    id: "ACT" + Date.now().toString(36),
    user: store.session.name,
    color: store.session.color,
    text,
    ts: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  });
  if (team.activities.length > 40) team.activities.length = 40;
}

function formatRichText(raw) {
  let s = esc(raw);
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__(.+?)__/g, "<u>$1</u>");
  s = s.replace(/~~(.+?)~~/g, "<s>$1</s>");
  s = s.replace(/\*(.+?)\*/g, "<em>$1</em>");
  s = s.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" style="color:var(--neon-cyan);text-decoration:underline;">$1</a>');
  return s;
}

export function openNewGroupModal(ui) {
  const proj = store.getActiveProject();
  const team = ensureTeam(proj);
  ui.openModal("Novo Grupo de Chat", `
    <div class="field"><label>Nome do Grupo</label><input type="text" id="ngName" placeholder="Ex: Técnica de Palco / Financeiro"></div>
    <div class="grid-2">
      <div class="field"><label>Senha do Grupo (opcional)</label><input type="text" id="ngPass" placeholder="Vazio = aberto"></div>
      <div class="field"><label>Admins (vírgula)</label><input type="text" id="ngAdmins" value="${esc(store.session.name)}"></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
      <button class="btn btn-ghost" id="ngCancel">Cancelar</button>
      <button class="btn btn-neon" id="ngSave">Criar Grupo</button>
    </div>
  `, (body) => {
    body.querySelector("#ngCancel").onclick = () => ui.closeModal();
    body.querySelector("#ngSave").onclick = () => {
      const name = body.querySelector("#ngName").value.trim();
      if (!name) return;
      const id = "grp-" + Date.now().toString(36);
      team.chats.push({
        id,
        name,
        type: "group",
        password: body.querySelector("#ngPass").value,
        admins: body.querySelector("#ngAdmins").value.split(",").map(x => x.trim()).filter(Boolean),
        members: [],
        messages: []
      });
      unlockedGroups.add(id);
      activeChatId = id;
      teamSubTab = "chat";
      logTeamActivity(`criou o grupo de chat "${name}"`);
      store.save(true);
      ui.closeModal();
      ui.toast(`Grupo "${name}" criado!`);
    };
  });
}

function openPrivateChatModal(ui, team) {
  const peers = Array.from(collab.peers.values()).map(p => p.user?.name).filter(Boolean);
  ui.openModal("Iniciar Chat Privado (DM)", `
    <div class="field"><label>Nome do Colaborador</label><input type="text" id="dmUser" placeholder="Digite o nome ou escolha abaixo"></div>
    ${peers.length ? `
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${peers.map(n => `<button type="button" class="micro-btn" data-dmpick="${esc(n)}">🟢 ${esc(n)}</button>`).join("")}
      </div>
    ` : `<div style="font-size:12px;color:var(--muted);">Você pode digitar qualquer nome de membro da equipe.</div>`}
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
      <button class="btn btn-ghost" id="dmCancel">Cancelar</button>
      <button class="btn btn-neon" id="dmOk">Abrir Chat Privado</button>
    </div>
  `, (body) => {
    const inp = body.querySelector("#dmUser");
    body.querySelectorAll("[data-dmpick]").forEach(b => { b.onclick = () => { inp.value = b.dataset.dmpick; }; });
    body.querySelector("#dmCancel").onclick = () => ui.closeModal();
    body.querySelector("#dmOk").onclick = () => {
      const target = inp.value.trim();
      if (!target) return;
      const pair = [store.session.name, target].sort();
      let dm = team.chats.find(c => c.type === "dm" && c.members?.length === 2 && c.members[0] === pair[0] && c.members[1] === pair[1]);
      if (!dm) {
        dm = { id: "dm-" + Date.now().toString(36), name: `DM: ${pair[0]} ↔ ${pair[1]}`, type: "dm", password: "", admins: pair, members: pair, messages: [] };
        team.chats.push(dm);
      }
      activeChatId = dm.id;
      unlockedGroups.add(dm.id);
      store.save(true);
      ui.closeModal();
    };
  });
}

export function renderTeam(root, ui) {
  const proj = store.getActiveProject();
  const team = ensureTeam(proj);

  root.innerHTML = `
    <div class="toolbar">
      <div class="seg-control">
        <button class="seg-btn ${teamSubTab === "summary" ? "active" : ""}" id="tsSum">👥 Resumo da Equipe</button>
        <button class="seg-btn ${teamSubTab === "chat" ? "active" : ""}" id="tsChat">💬 Chat & Grupos (${team.chats.length})</button>
        <button class="seg-btn ${teamSubTab === "board" ? "active" : ""}" id="tsBoard">📌 Mural & Mind Map (${team.board.nodes.length})</button>
        <button class="seg-btn ${teamSubTab === "roles" ? "active" : ""}" id="tsRoles">🔐 Roles & Permissions</button>
      </div>
      <div class="toolbar-group" id="teamSubActions"></div>
    </div>
    <div id="teamBody"></div>
  `;

  root.querySelector("#tsSum").onclick = () => { teamSubTab = "summary"; renderTeam(root, ui); };
  root.querySelector("#tsChat").onclick = () => { teamSubTab = "chat"; renderTeam(root, ui); };
  root.querySelector("#tsBoard").onclick = () => { teamSubTab = "board"; renderTeam(root, ui); };
  root.querySelector("#tsRoles").onclick = () => { teamSubTab = "roles"; renderTeam(root, ui); };

  const body = root.querySelector("#teamBody");
  const acts = root.querySelector("#teamSubActions");

  if (teamSubTab === "summary") {
    renderTeamSummary(body, team);
  } else if (teamSubTab === "chat") {
    acts.innerHTML = `
      <button class="btn btn-sm" id="btnNewDm">✉ Chat Privado</button>
      <button class="btn btn-sm btn-neon" id="btnNewGrp">+ Novo Grupo</button>
    `;
    acts.querySelector("#btnNewDm").onclick = () => openPrivateChatModal(ui, team);
    acts.querySelector("#btnNewGrp").onclick = () => openNewGroupModal(ui);
    renderTeamChat(body, team, ui);
  } else if (teamSubTab === "roles") {
    renderRolesTab(body, team, ui);
  } else {
    acts.innerHTML = `
      <button class="btn btn-sm btn-neon" id="btnAddSticky">+ Nova Nota no Mural</button>
      ${connectFromNodeId ? `<button class="btn btn-sm btn-danger" id="btnCancelConn">Cancelar Seta</button>` : ""}
    `;
    acts.querySelector("#btnAddSticky").onclick = () => {
      const idx = team.board.nodes.length;
      team.board.nodes.push({
        id: "SN" + Date.now().toString(36),
        x: Math.round((-boardCam.x + 80 + (idx * 44) % 360) / boardCam.scale),
        y: Math.round((-boardCam.y + 60 + (idx * 36) % 220) / boardCam.scale),
        w: 210,
        h: 240,
        color: STICKY_COLORS[idx % STICKY_COLORS.length].bg,
        font: "sans",
        opacity: 0.96,
        pinned: false,
        image: "",
        author: store.session.name,
        text: "Nova ideia / nota..."
      });
      logTeamActivity("adicionou uma nota no Mural da Equipe");
      store.save(true);
    };
    const cancelBtn = acts.querySelector("#btnCancelConn");
    if (cancelBtn) cancelBtn.onclick = () => { connectFromNodeId = null; renderTeam(root, ui); };
    renderTeamBoard(body, team, ui);
  }
}

function renderTeamSummary(container, team) {
  const onlineList = [
    { name: store.session.name, color: store.session.color, status: "Você (Online)", target: collab.lastLocalFocus?.targetId || "Navegando" },
    ...Array.from(collab.peers.values()).map(p => ({
      name: p.user?.name || "Colaborador",
      color: p.user?.color || "#ff2a85",
      status: "Online na sala",
      target: p.targetId || "Navegando"
    }))
  ];

  container.innerHTML = `
    <div class="grid-2">
      <div class="card">
        <h3>🟢 Online Agora (${onlineList.length})</h3>
        ${onlineList.map(u => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 11px;border:1px solid var(--border);border-radius:10px;margin-bottom:7px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <span class="user-avatar" style="width:30px;height:30px;background:${u.color};font-size:12px;">${esc(u.name.slice(0,1).toUpperCase())}</span>
              <div>
                <strong style="font-size:13.5px;">${esc(u.name)}</strong>
                <div style="font-size:11px;color:var(--muted);">${esc(u.status)}</div>
              </div>
            </div>
            <span class="chip chip-cyan">${esc(u.target)}</span>
          </div>
        `).join("")}
      </div>

      <div class="card">
        <h3>⚡ Últimas Atividades da Equipe</h3>
        ${team.activities.length ? team.activities.slice(0, 14).map(a => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;border-bottom:1px solid var(--border);font-size:12.5px;">
            <div>
              <strong style="color:${a.color || "var(--neon-cyan)"};">${esc(a.user)}</strong>
              <span style="margin-left:5px;">${esc(a.text)}</span>
            </div>
            <span class="mono" style="font-size:10.5px;color:var(--muted);">${esc(a.ts)}</span>
          </div>
        `).join("") : `<div style="color:var(--muted);font-size:13px;">Nenhuma atividade registrada ainda. Envie mensagens, crie notas no mural ou edite tarefas para ver o feed ao vivo.</div>`}
      </div>
    </div>
  `;
}

function renderTeamChat(container, team, ui) {
  const myName = store.session.name;
  const visibleChats = team.chats.filter(c => c.type !== "dm" || (c.members || []).includes(myName));
  const current = visibleChats.find(c => c.id === activeChatId) || visibleChats[0];
  if (current) activeChatId = current.id;

  const isLocked = current && current.password && !unlockedGroups.has(current.id);
  const isAdmin = current && (current.admins || []).includes(myName);

  container.innerHTML = `
    <div class="chat-shell">
      <div class="card chat-sidebar" style="padding:12px;margin:0;">
        <div class="section-micro"><span>GRUPOS & CHATS PRIVADOS</span></div>
        ${visibleChats.map(c => `
          <button data-cid="${esc(c.id)}" class="nav-item ${current?.id === c.id ? "active" : ""}" style="padding:8px 10px;">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">
              ${c.type === "dm" ? "✉" : (c.password ? "🔒" : "#")} ${esc(c.name)}
            </span>
            <span class="nav-pill">${(c.messages || []).length}</span>
          </button>
        `).join("")}
      </div>

      <div class="card chat-main" style="margin:0;">
        ${!current ? `<div style="color:var(--muted);padding:30px;text-align:center;">Crie um grupo ou chat privado.</div>` : isLocked ? `
          <div style="margin:auto;text-align:center;max-width:340px;">
            <h3>🔒 Grupo Protegido por Senha</h3>
            <p style="font-size:12.5px;color:var(--muted);">Digite a senha do grupo <strong>${esc(current.name)}</strong> para acessar.</p>
            <input type="password" id="grpUnlockPass" placeholder="Senha do grupo..." style="margin-bottom:10px;">
            <button class="btn btn-neon btn-sm" id="btnUnlockGrp">Desbloquear</button>
          </div>
        ` : `
          <div style="display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1px solid var(--border);margin-bottom:8px;">
            <div>
              <strong style="font-size:15px;">${current.type === "dm" ? "✉" : "#"} ${esc(current.name)}</strong>
              <div style="font-size:11px;color:var(--muted);">Admins: ${esc((current.admins || []).join(", ") || "—")} ${current.password ? "• 🔒 Com senha" : ""}</div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${isAdmin && current.id !== "grp-geral" ? `<button class="btn btn-sm btn-danger" id="btnDelChat">Excluir</button>` : ""}
              ${!teamChatMultiSelect.mode ? `<button class="btn btn-sm" id="teamMultiSelectBtn" title="Selecionar múltiplas mensagens">☑ Selecionar</button>` : ""}
            </div>
          </div>

          <div class="chat-feed" id="chatFeed">
            ${(current.messages || []).map(m => {
              const isSelected = teamChatMultiSelect.selectedTeamMsgIds.has(m.id);
              return `
                <div class="chat-bubble ${m.author === myName ? "mine" : ""} ${isSelected ? "selected" : ""}" data-msg-id="${esc(m.id)}">
                  ${teamChatMultiSelect.mode ? `<input type="checkbox" class="msg-select-checkbox" data-msg-id="${esc(m.id)}" ${isSelected ? "checked" : ""}>` : ""}
                  <div style="display:flex;justify-content:space-between;gap:12px;font-size:11px;margin-bottom:3px;">
                    <strong style="color:${m.color || "var(--neon-cyan)"};">${esc(m.author)}</strong>
                    <span class="mono" style="color:var(--muted);">${esc(m.ts)}</span>
                  </div>
                  <div>${formatRichText(m.text || "")}</div>
                  ${m.link ? `
                    <div class="chat-link-card">
                      <span>🔗 <strong>${esc(m.link.title || m.link.url)}</strong></span>
                      <button class="btn btn-sm btn-neon" data-chat-open="${esc(m.link.url)}">Abrir ↗</button>
                    </div>
                  ` : ""}
                  ${m.file ? `
                    <div class="chat-link-card" style="background:rgba(168,85,247,0.14);border-color:rgba(168,85,247,0.45);">
                      <span>📎 <strong>${esc(m.file.name)}</strong> <span style="color:var(--muted);">(${esc(m.file.size)})</span></span>
                      ${m.file.dataUrl ? `<a class="btn btn-sm" href="${m.file.dataUrl}" download="${esc(m.file.name)}">⬇ Baixar</a>` : ""}
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("") || `<div style="color:var(--muted);margin:auto;">Nenhuma mensagem ainda. Comece a conversa!</div>`}
          </div>

          ${teamChatMultiSelect.mode ? `
            <div class="bulk-actions-bar" id="teamBulkActions">
              <span class="bulk-count">${teamChatMultiSelect.selectedIds.size} selecionada(s)</span>
              <button class="btn btn-danger btn-sm" id="teamBulkDelete">🗑 Excluir Selecionadas</button>
              <button class="btn btn-ghost btn-sm" id="teamCancelMulti">Cancelar</button>
            </div>
          ` : ""}

          <div style="padding-top:8px;border-top:1px solid var(--border);">
            <div class="chat-fmt-bar">
              <button class="micro-btn" data-fmt="**"><strong>B</strong></button>
              <button class="micro-btn" data-fmt="*"><em>I</em></button>
              <button class="micro-btn" data-fmt="__"><u>U</u></button>
              <button class="micro-btn" data-fmt="~~"><s>S</s></button>
              <button class="micro-btn" id="btnChatLink">🔗 Link Destacado</button>
              <label class="micro-btn" style="cursor:pointer;">📎 Arquivo <input type="file" id="inpChatFile" style="display:none;"></label>
            </div>
            <div style="display:flex;gap:8px;">
              <input type="text" id="chatInput" data-mentions="1" placeholder="Escreva uma mensagem... (use @ para mencionar, **negrito**, *itálico*)">
              <button class="btn btn-neon btn-sm" id="btnChatSend">Enviar ↗</button>
            </div>
          </div>
        `}
      </div>
    </div>
  `;

  container.querySelectorAll("[data-cid]").forEach(btn => {
    btn.onclick = () => { activeChatId = btn.dataset.cid; renderTeamChat(container, team, ui); };
  });

  if (isLocked) {
    container.querySelector("#btnUnlockGrp").onclick = () => {
      const val = container.querySelector("#grpUnlockPass").value;
      if (val === current.password) {
        unlockedGroups.add(current.id);
        renderTeamChat(container, team, ui);
      } else ui.toast("Senha incorreta!");
    };
    return;
  }

  if (!current) return;
  const feed = container.querySelector("#chatFeed");
  if (feed) feed.scrollTop = feed.scrollHeight;

  const delBtn = container.querySelector("#btnDelChat");
  if (delBtn) {
    delBtn.onclick = () => {
      team.chats = team.chats.filter(c => c.id !== current.id);
      activeChatId = "grp-geral";
      store.save(true);
    };
  }

  // Phase 3: Multi-select handlers for Team Chat
  const teamMultiBtn = container.querySelector("#teamMultiSelectBtn");
  if (teamMultiBtn) {
    teamMultiBtn.onclick = () => {
      teamChatMultiSelect.mode = true;
      renderTeamChat(container, team, ui);
    };
  }

  const teamBulkDeleteBtn = container.querySelector("#teamBulkDelete");
  const teamCancelMultiBtn = container.querySelector("#teamCancelMulti");
  if (teamBulkDeleteBtn) {
    teamBulkDeleteBtn.onclick = () => teamBulkDeleteMessages(container, ui, team, current);
  }
  if (teamCancelMultiBtn) {
    teamCancelMultiBtn.onclick = () => {
      teamChatMultiSelect.mode = false;
      teamChatMultiSelect.selectedTeamMsgIds.clear();
      renderTeamChat(container, team, ui);
    };
  }

  // Click on message to toggle selection (only in multi-select mode)
  container.querySelectorAll(".chat-bubble[data-msg-id]").forEach(el => {
    el.onclick = (e) => {
      if (teamChatMultiSelect.mode && !e.target.closest(".msg-select-checkbox")) {
        const msgId = el.dataset.msgId;
        if (teamChatMultiSelect.selectedTeamMsgIds.has(msgId)) teamChatMultiSelect.selectedTeamMsgIds.delete(msgId);
        else teamChatMultiSelect.selectedTeamMsgIds.add(msgId);
        renderTeamChat(container, team, ui);
      }
    };
  });

  // Checkbox changes
  container.querySelectorAll(".msg-select-checkbox").forEach(chk => {
    chk.onchange = (e) => {
      e.stopPropagation();
      const msgId = chk.dataset.msgId;
      if (chk.checked) teamChatMultiSelect.selectedTeamMsgIds.add(msgId);
      else teamChatMultiSelect.selectedTeamMsgIds.delete(msgId);
      renderTeamChat(container, team, ui);
    };
  });

  container.querySelectorAll("[data-chat-open]").forEach(btn => {
    btn.onclick = () => {
      if (window.electronAPI?.openExternal) window.electronAPI.openExternal(btn.dataset.chatOpen);
      else window.open(btn.dataset.chatOpen, "_blank");
    };
  });

  const inp = container.querySelector("#chatInput");
  container.querySelectorAll("[data-fmt]").forEach(btn => {
    btn.onclick = () => {
      const tok = btn.dataset.fmt;
      const s = inp.selectionStart ?? inp.value.length;
      const e = inp.selectionEnd ?? inp.value.length;
      const sel = inp.value.slice(s, e) || "texto";
      inp.value = inp.value.slice(0, s) + tok + sel + tok + inp.value.slice(e);
      inp.focus();
    };
  });

  const pushMsg = (extra = {}) => {
    const text = inp.value.trim();
    if (!text && !extra.link && !extra.file) return;
    current.messages = current.messages || [];
    current.messages.push({
      id: "M" + Date.now().toString(36),
      author: myName,
      color: store.session.color,
      text,
      ts: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
      ...extra
    });
    inp.value = "";
    logTeamActivity(`enviou mensagem em "${current.name}"`);
    store.save(true);
  };

  container.querySelector("#btnChatSend").onclick = () => pushMsg();
  inp.onkeydown = (e) => { if (e.key === "Enter") pushMsg(); };

  container.querySelector("#btnChatLink").onclick = () => {
    ui.openModal("Enviar Link Destacado", `
      <div class="field"><label>Título do Link</label><input type="text" id="clTitle" placeholder="Ex: Rider Técnico Atualizado"></div>
      <div class="field"><label>URL</label><input type="url" id="clUrl" placeholder="https://..."></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
        <button class="btn btn-ghost" id="clCancel">Cancelar</button>
        <button class="btn btn-neon" id="clSend">Enviar Link</button>
      </div>
    `, (body) => {
      body.querySelector("#clCancel").onclick = () => ui.closeModal();
      body.querySelector("#clSend").onclick = () => {
        const url = body.querySelector("#clUrl").value.trim();
        if (!url) return;
        pushMsg({ link: { title: body.querySelector("#clTitle").value.trim() || url, url } });
        ui.closeModal();
      };
    });
  };

  container.querySelector("#inpChatFile").onchange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeKb = `${Math.max(1, Math.round(file.size / 1024))} KB`;
    if (file.size <= 400 * 1024) {
      const r = new FileReader();
      r.onload = () => pushMsg({ file: { name: file.name, size: sizeKb, dataUrl: r.result } });
      r.readAsDataURL(file);
    } else {
      pushMsg({ file: { name: file.name, size: sizeKb, dataUrl: "" } });
      ui.toast("Arquivo anexado (referência — >400KB).");
    }
  };
}

function renderTeamBoard(container, team, ui) {
  const { nodes, edges } = team.board;
  nodes.forEach(n => {
    if (!n.w) n.w = 210;
    if (!n.h) n.h = 240;
  });

  // Compute exact point on rectangle border along ray from center toward (tx, ty)
  const rectEdgePoint = (node, tx, ty, inset = 0) => {
    const cx = node.x + node.w / 2;
    const cy = node.y + node.h / 2;
    const dx = tx - cx;
    const dy = ty - cy;
    if (dx === 0 && dy === 0) return { x: cx, y: cy };
    const hw = Math.max(10, node.w / 2 - inset);
    const hh = Math.max(10, node.h / 2 - inset);
    const t = Math.min(Math.abs(hw / (dx || 1e-6)), Math.abs(hh / (dy || 1e-6)));
    return { x: cx + dx * t, y: cy + dy * t };
  };

  const buildEdgesSvg = () => {
    const defs = [];
    const paths = [];
    const OFF = 3000; // SVG offset so negative world coords render cleanly
    edges.forEach((ed, idx) => {
      const a = nodes.find(n => n.id === ed.from);
      const b = nodes.find(n => n.id === ed.to);
      if (!a || !b) return;
      const acx = a.x + a.w / 2, acy = a.y + a.h / 2;
      const bcx = b.x + b.w / 2, bcy = b.y + b.h / 2;

      const p1 = rectEdgePoint(a, bcx, bcy, 0);
      // Slight 6px overlap onto target border so the green arrowhead sits crisply on top!
      const p2 = rectEdgePoint(b, acx, acy, 6);

      const x1 = p1.x + OFF, y1 = p1.y + OFF;
      const x2 = p2.x + OFF, y2 = p2.y + OFF;

      // Adaptive smooth cubic Bezier curve
      const dx = x2 - x1, dy = y2 - y1;
      const dist = Math.hypot(dx, dy) || 1;
      const bend = Math.min(90, dist * 0.28);
      const nx = -dy / dist, ny = dx / dist;
      const cx1 = x1 + dx * 0.33 + nx * bend * 0.55;
      const cy1 = y1 + dy * 0.33 + ny * bend * 0.55;
      const cx2 = x1 + dx * 0.67 + nx * bend * 0.55;
      const cy2 = y1 + dy * 0.67 + ny * bend * 0.55;

      const gid = `rgGrad-${idx}`;
      defs.push(`
        <linearGradient id="${gid}" gradientUnits="userSpaceOnUse" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">
          <stop offset="0%" stop-color="#ef4444"/>
          <stop offset="55%" stop-color="#f59e0b"/>
          <stop offset="100%" stop-color="#22c55e"/>
        </linearGradient>
      `);
      paths.push(`<path d="M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}" fill="none" stroke="url(#${gid})" stroke-width="3" stroke-linecap="round" marker-end="url(#arrowHeadGreen)"/>`);
    });

    return `
      <defs>
        <marker id="arrowHeadGreen" markerWidth="11" markerHeight="8" refX="9" refY="4" orient="auto">
          <polygon points="0 0, 11 4, 0 8" fill="#22c55e" stroke="#05080d" stroke-width="0.6"/>
        </marker>
        ${defs.join("")}
      </defs>
      ${paths.join("")}
    `;
  };

  container.innerHTML = `
    <div class="board-viewport" id="boardViewport">
      <div class="board-hint">Arraste o fundo p/ mover • Scroll p/ zoom • Botão direito p/ centralizar • Teclas + / - / 0</div>

      <div class="board-world" id="boardWorld" style="transform:translate(${boardCam.x}px,${boardCam.y}px) scale(${boardCam.scale});">
        ${nodes.map(n => {
          const fontObj = STICKY_FONTS.find(f => f.id === n.font) || STICKY_FONTS[0];
          return `
            <div class="sticky-note ${connectFromNodeId === n.id ? "connecting" : ""}" data-snid="${esc(n.id)}"
                 style="left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px;background:${n.color};opacity:${n.opacity ?? 0.96};font-family:${fontObj.css};">
              <div class="sticky-head" data-sndrag="${esc(n.id)}">
                <span>${n.pinned ? "📌" : "📝"} ${esc(n.author || "Equipe")}</span>
                <div style="display:flex;gap:3px;">
                  <button class="sticky-btn" data-snconn="${esc(n.id)}" title="Conectar seta (Vermelho → Verde)">➔</button>
                  <button class="sticky-btn" data-snpin="${esc(n.id)}" title="${n.pinned ? "Desafixar" : "Fixar posição"}">${n.pinned ? "🔓" : "📌"}</button>
                  <button class="sticky-btn" data-sndel="${esc(n.id)}" title="Excluir nota">✕</button>
                </div>
              </div>
              ${n.image ? `<img class="sticky-img" src="${esc(n.image)}" alt="Anexo">` : ""}
              <textarea class="sticky-body" data-sntxt="${esc(n.id)}" data-mentions="1">${esc(n.text)}</textarea>
              <div class="sticky-tools">
                <button class="sticky-btn" data-sncol="${esc(n.id)}" title="Trocar cor">🎨</button>
                <button class="sticky-btn" data-snfont="${esc(n.id)}" title="Trocar fonte">Aa</button>
                <button class="sticky-btn" data-snimg="${esc(n.id)}" title="Adicionar/remover imagem">🖼</button>
                <input type="range" min="0.45" max="1" step="0.05" value="${n.opacity ?? 0.96}" data-snop="${esc(n.id)}" style="width:52px;" title="Transparência">
              </div>
              <div class="sticky-resize-handle" data-snresize="${esc(n.id)}" title="Arraste para redimensionar">◢</div>
            </div>
          `;
        }).join("")}

        <svg class="board-svg-layer" id="boardSvgLayer">${buildEdgesSvg()}</svg>
      </div>

      ${!nodes.length ? `<div style="position:absolute;inset:0;display:grid;place-items:center;color:var(--muted);pointer-events:none;">Clique em "+ Nova Nota no Mural" para criar post-its e conectá-los com setas.</div>` : ""}

      <div class="board-controls glass-strong">
        <button class="btn btn-sm" id="bcZoomOut" title="Diminuir Zoom (-)">−</button>
        <span class="mono" style="font-size:11.5px;min-width:44px;text-align:center;" id="bcZoomLbl">${Math.round(boardCam.scale * 100)}%</span>
        <button class="btn btn-sm" id="bcZoomIn" title="Aumentar Zoom (+)">+</button>
        <button class="btn btn-sm btn-neon" id="bcCenter" title="Centralizar Mural (0 ou Botão Direito)">⌖ Centralizar</button>
      </div>
    </div>
  `;

  const vp = container.querySelector("#boardViewport");
  const world = container.querySelector("#boardWorld");
  const svgLayer = container.querySelector("#boardSvgLayer");
  const zoomLbl = container.querySelector("#bcZoomLbl");

  const applyCam = () => {
    world.style.transform = `translate(${boardCam.x}px, ${boardCam.y}px) scale(${boardCam.scale})`;
    zoomLbl.textContent = `${Math.round(boardCam.scale * 100)}%`;
  };

  const centerBoard = () => {
    if (!nodes.length) {
      boardCam = { x: 60, y: 40, scale: 1 };
    } else {
      const minX = Math.min(...nodes.map(n => n.x));
      const minY = Math.min(...nodes.map(n => n.y));
      const maxX = Math.max(...nodes.map(n => n.x + n.w));
      const maxY = Math.max(...nodes.map(n => n.y + n.h));
      const rect = vp.getBoundingClientRect();
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      boardCam.scale = 1;
      boardCam.x = Math.round(rect.width / 2 - cx);
      boardCam.y = Math.round(rect.height / 2 - cy);
    }
    applyCam();
    ui.toast("Mural centralizado!");
  };

  const setZoom = (nextScale, pivotX = null, pivotY = null) => {
    const clamped = Math.max(0.35, Math.min(2.2, Number(nextScale.toFixed(2))));
    const rect = vp.getBoundingClientRect();
    const px = pivotX ?? rect.width / 2;
    const py = pivotY ?? rect.height / 2;
    const wx = (px - boardCam.x) / boardCam.scale;
    const wy = (py - boardCam.y) / boardCam.scale;
    boardCam.scale = clamped;
    boardCam.x = Math.round(px - wx * clamped);
    boardCam.y = Math.round(py - wy * clamped);
    applyCam();
  };

  // Pan by dragging background
  vp.onmousedown = (e) => {
    if (e.button !== 0 || e.target.closest(".sticky-note") || e.target.closest(".board-controls")) return;
    vp.classList.add("panning");
    const sx = e.clientX - boardCam.x, sy = e.clientY - boardCam.y;
    const onMove = (ev) => {
      boardCam.x = ev.clientX - sx;
      boardCam.y = ev.clientY - sy;
      applyCam();
    };
    const onUp = () => {
      vp.classList.remove("panning");
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
  };

  // Mouse wheel zoom centered on cursor
  vp.addEventListener("wheel", (e) => {
    e.preventDefault();
    const rect = vp.getBoundingClientRect();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom(boardCam.scale * factor, e.clientX - rect.left, e.clientY - rect.top);
  }, { passive: false });

  // Right-click on canvas to center
  vp.oncontextmenu = (e) => {
    if (e.target.closest("textarea, input")) return;
    e.preventDefault();
    centerBoard();
  };

  // Controls
  container.querySelector("#bcZoomIn").onclick = () => setZoom(boardCam.scale + 0.15);
  container.querySelector("#bcZoomOut").onclick = () => setZoom(boardCam.scale - 0.15);
  container.querySelector("#bcCenter").onclick = centerBoard;

  // Keyboard shortcuts (+, -, 0) when not typing
  const onKey = (e) => {
    if (!document.body.contains(vp)) { window.removeEventListener("keydown", onKey); return; }
    if (document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    if (e.key === "+" || e.key === "=") setZoom(boardCam.scale + 0.15);
    else if (e.key === "-") setZoom(boardCam.scale - 0.15);
    else if (e.key === "0") centerBoard();
  };
  window.addEventListener("keydown", onKey);

  // Drag sticky notes (camera-aware!)
  container.querySelectorAll("[data-sndrag]").forEach(head => {
    head.onmousedown = (e) => {
      if (e.target.closest("button")) return;
      e.stopPropagation();
      const nid = head.dataset.sndrag;
      const node = nodes.find(x => x.id === nid);
      if (!node || node.pinned) return;
      const card = head.closest(".sticky-note");
      const startX = e.clientX, startY = e.clientY;
      const origX = node.x, origY = node.y;

      const onMove = (ev) => {
        node.x = Math.round(origX + (ev.clientX - startX) / boardCam.scale);
        node.y = Math.round(origY + (ev.clientY - startY) / boardCam.scale);
        card.style.left = `${node.x}px`;
        card.style.top = `${node.y}px`;
        svgLayer.innerHTML = buildEdgesSvg();
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        store.save(true, true);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    };
  });

  // Resize sticky notes via corner handle
  container.querySelectorAll("[data-snresize]").forEach(handle => {
    handle.onmousedown = (e) => {
      e.stopPropagation();
      const nid = handle.dataset.snresize;
      const node = nodes.find(x => x.id === nid);
      if (!node) return;
      const card = handle.closest(".sticky-note");
      const startX = e.clientX, startY = e.clientY;
      const origW = node.w, origH = node.h;

      const onMove = (ev) => {
        node.w = Math.max(170, Math.min(480, Math.round(origW + (ev.clientX - startX) / boardCam.scale)));
        node.h = Math.max(150, Math.min(620, Math.round(origH + (ev.clientY - startY) / boardCam.scale)));
        card.style.width = `${node.w}px`;
        card.style.height = `${node.h}px`;
        svgLayer.innerHTML = buildEdgesSvg();
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        store.save(true, true);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    };
  });

  // Connect arrow
  container.querySelectorAll("[data-snconn]").forEach(btn => {
    btn.onclick = () => {
      const nid = btn.dataset.snconn;
      if (!connectFromNodeId) {
        connectFromNodeId = nid;
        ui.toast("Clique no botão ➔ de outra nota para conectar (Vermelho → Verde).");
        renderTeamBoard(container, team, ui);
      } else if (connectFromNodeId === nid) {
        connectFromNodeId = null;
        renderTeamBoard(container, team, ui);
      } else {
        const exists = edges.findIndex(e => e.from === connectFromNodeId && e.to === nid);
        if (exists >= 0) edges.splice(exists, 1);
        else edges.push({ from: connectFromNodeId, to: nid });
        connectFromNodeId = null;
        store.save(true);
      }
    };
  });

  container.querySelectorAll("[data-snpin]").forEach(btn => {
    btn.onclick = () => { const n = nodes.find(x => x.id === btn.dataset.snpin); if (n) { n.pinned = !n.pinned; store.save(true); } };
  });
  container.querySelectorAll("[data-sndel]").forEach(btn => {
    btn.onclick = () => {
      const id = btn.dataset.sndel;
      team.board.nodes = nodes.filter(x => x.id !== id);
      team.board.edges = edges.filter(e => e.from !== id && e.to !== id);
      store.save(true);
    };
  });
  container.querySelectorAll("[data-sntxt]").forEach(ta => {
    ta.oninput = (e) => {
      const n = nodes.find(x => x.id === ta.dataset.sntxt);
      if (n) {
        n.text = e.target.value;
        // Subtle vertical growth if text overflows slightly (capped at 360px unless manually resized)
        if (ta.scrollHeight > ta.clientHeight && n.h < 340) {
          n.h = Math.min(340, n.h + 22);
          ta.closest(".sticky-note").style.height = `${n.h}px`;
          svgLayer.innerHTML = buildEdgesSvg();
        }
        store.save(true, true);
      }
    };
  });
  container.querySelectorAll("[data-sncol]").forEach(btn => {
    btn.onclick = () => {
      const n = nodes.find(x => x.id === btn.dataset.sncol);
      if (!n) return;
      const idx = STICKY_COLORS.findIndex(c => c.bg === n.color);
      n.color = STICKY_COLORS[(idx + 1) % STICKY_COLORS.length].bg;
      store.save(true);
    };
  });
  container.querySelectorAll("[data-snfont]").forEach(btn => {
    btn.onclick = () => {
      const n = nodes.find(x => x.id === btn.dataset.snfont);
      if (!n) return;
      const idx = STICKY_FONTS.findIndex(f => f.id === n.font);
      n.font = STICKY_FONTS[(idx + 1) % STICKY_FONTS.length].id;
      store.save(true);
    };
  });
  container.querySelectorAll("[data-snop]").forEach(rng => {
    rng.oninput = (e) => {
      const n = nodes.find(x => x.id === rng.dataset.snop);
      if (!n) return;
      n.opacity = parseFloat(e.target.value);
      rng.closest(".sticky-note").style.opacity = String(n.opacity);
      store.save(true, true);
    };
  });
  container.querySelectorAll("[data-snimg]").forEach(btn => {
    btn.onclick = () => {
      const n = nodes.find(x => x.id === btn.dataset.snimg);
      if (!n) return;
      ui.promptModal("Imagem na Nota", "Cole a URL da imagem (ou deixe vazio para remover)", "https://...", (url) => {
        n.image = url;
        store.save(true);
      });
    };
  });
}

// Phase 3: Bulk delete messages for Team Chat
function teamBulkDeleteMessages(container, ui, team, currentChat) {
  if (teamChatMultiSelect.selectedTeamMsgIds.size === 0) return;
  
  const confirmed = confirm(`Excluir ${teamChatMultiSelect.selectedTeamMsgIds.size} mensagem(ns) selecionada(s)? Esta ação não pode ser desfeita.`);
  if (!confirmed) return;

  const deletedIds = Array.from(teamChatMultiSelect.selectedTeamMsgIds);
  currentChat.messages = currentChat.messages.filter(m => !teamChatMultiSelect.selectedTeamMsgIds.has(m.id));
  
  teamChatMultiSelect.mode = false;
  teamChatMultiSelect.selectedTeamMsgIds.clear();
  store.save(true, true);
  
  // Broadcast deletion to collaborators
  collab.send({ type: "team-bulk-delete", chatId: currentChat.id, deletedIds });
  
  ui.toast(`${deletedIds.length} mensagem(s) excluída(s).`);
  renderTeamChat(container, team, ui);
}

// Phase 2: Roles & Permissions tab
function renderRolesTab(container, team, ui) {
  team.roles = team.roles || { admin: {}, member: {}, viewer: {} };
  team.members = team.members || [];
  const me = store.session.name;
  const myMember = team.members.find(m => m.id === me);
  const isAdmin = myMember?.role === "admin";

  if (!isAdmin) {
    container.innerHTML = `<div class="card"><p>Você não tem permissão para gerenciar roles.</p></div>`;
    return;
  }

  const allPerms = [
    "canInvite",
    "canKick",
    "canManageRoles",
    "canEditMessages",
    "canDeleteMessages",
    "canCreateChats",
    "canManageBoard",
    "canViewAnalytics",
    "canExportData"
  ];

  const roleOptions = [
    { id: "admin", label: "👑 Admin" },
    { id: "member", label: "👤 Member" },
    { id: "viewer", label: "👁 Viewer" }
  ];

  container.innerHTML = `
    <div class="roles-tab">
      <div class="card">
        <h3>Matriz de Permissões</h3>
        <div class="perm-matrix" id="permMatrix"></div>
      </div>
      <div class="card">
        <h3>Atribuição de Roles</h3>
        <div id="roleAssign"></div>
      </div>
    </div>
  `;

  // Render permission matrix
  const matrixEl = container.querySelector("#permMatrix");
  matrixEl.innerHTML = `
    <table class="perm-table">
      <thead>
        <tr><th>Permissão</th><th>Admin</th><th>Member</th><th>Viewer</th></tr>
      </thead>
      <tbody>
        ${allPerms.map(p => `
          <tr>
            <td>${p}</td>
            ${roleOptions.map(r => `
              <td>
                <input type="checkbox" class="perm-chk" data-role="${r.id}" data-perm="${p}" ${team.roles[r.id]?.[p] ? "checked" : ""}>
              </td>
            `).join("")}
          </tr>
        `).join("")}
      </tbody>
    </table>
  `;

  // Handle permission changes
  container.querySelectorAll(".perm-chk").forEach(chk => {
    chk.onchange = () => {
      const role = chk.dataset.role;
      const perm = chk.dataset.perm;
      team.roles[role][perm] = chk.checked;
      store.save(true);
      collab.broadcastTeamPermChange(role, team.roles[role]);
    };
  });

  // Render role assignment
  const assignEl = container.querySelector("#roleAssign");
  const membersList = team.members.length > 0 ? team.members : [{ id: me, name: me, role: "admin" }];
  assignEl.innerHTML = membersList.map(m => `
    <div class="role-assign-row">
      <span>${esc(m.name || m.id)}</span>
      <select class="role-assign" data-member-id="${esc(m.id)}">
        ${roleOptions.map(r => `<option value="${r.id}" ${m.role === r.id ? "selected" : ""}>${r.label}</option>`).join("")}
      </select>
    </div>
  `).join("");

  // Handle role assignment changes
  container.querySelectorAll(".role-assign").forEach(sel => {
    sel.onchange = () => {
      const memberId = sel.dataset.memberId;
      const role = sel.value;
      const member = team.members.find(m => m.id === memberId);
      if (member) {
        member.role = role;
        store.save(true);
        collab.broadcastTeamRoleAssign(memberId, role);
      }
    };
  });
}
