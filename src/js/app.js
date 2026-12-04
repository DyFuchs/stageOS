import { store } from "./store.js";
import { MODULE_CATALOG, PROJECT_TEMPLATES, COLOR_PRESETS, createProjectFromTemplate } from "./templates.js";
import { collab } from "./collab.js";
import { initMentionsEngine } from "./mentions.js";
import { renderOverview } from "./modules/overview.js";
import { renderTeam, openNewGroupModal, openDirectChatWith } from "./modules/team.js";
import { renderTasks, openTaskModal, applyRemoteCoedit } from "./modules/tasks.js";
import { renderTags, openNewTagModal } from "./modules/tags.js";
import { renderAiChat, executeAgentAction, handleIncomingAiEvent } from "./modules/ai-chat.js";
import { renderFinance, openNewFinanceModal } from "./modules/finance.js";
import { renderCrm, openCrmModal } from "./modules/crm.js";
import { renderCalendar, openNewCalEventModal } from "./modules/calendar.js";
import { renderNotes, createNewNote } from "./modules/notes.js";
import { renderFiles, openNewFileModal } from "./modules/files.js";
import { renderSettings } from "./modules/settings.js";

let appInfo = { version: "1.2.0", platform: "web", isPackaged: false, serverRunning: false, serverPort: 8787, hostRoom: "", hasPassword: false, agentApiUrl: "http://127.0.0.1:4789", localIPs: [] };
let updaterState = { state: "idle", message: "Pronto para verificar atualizações no GitHub." };

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function setBootProgress(pct, msg) {
  const fill = document.getElementById("bootFill");
  const st = document.getElementById("bootStatus");
  if (fill) fill.style.width = `${pct}%`;
  if (st && msg) st.textContent = msg;
}

function finishBootSplash() {
  setBootProgress(100, "Pronto!");
  const sp = document.getElementById("bootSplash");
  if (!sp) return;
  setTimeout(() => {
    sp.classList.add("done");
    setTimeout(() => sp.remove(), 450);
  }, 240);
}

const ui = {
  toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove("show"), 2800);
  },
  openModal(title, html, onMount) {
    document.getElementById("modalTitle").textContent = title;
    const body = document.getElementById("modalBody");
    body.innerHTML = html;
    document.getElementById("modalBackdrop").classList.add("open");
    if (onMount) onMount(body);
    const firstInput = body.querySelector("input, textarea, select");
    if (firstInput) setTimeout(() => firstInput.focus(), 30);
  },
  closeModal() {
    document.getElementById("modalBackdrop").classList.remove("open");
  },
  promptModal(title, label, placeholder, onSubmit) {
    ui.openModal(title, `
      <div class="field"><label>${esc(label)}</label><input type="text" id="pmVal" placeholder="${esc(placeholder)}"></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
        <button class="btn btn-ghost" id="pmCancel">Cancelar</button>
        <button class="btn btn-neon" id="pmOk">Confirmar</button>
      </div>
    `, (body) => {
      const inp = body.querySelector("#pmVal");
      const submit = () => { const v = inp.value.trim(); if (!v) return; ui.closeModal(); onSubmit(v); };
      body.querySelector("#pmCancel").onclick = () => ui.closeModal();
      body.querySelector("#pmOk").onclick = submit;
      inp.onkeydown = (e) => { if (e.key === "Enter") submit(); };
    });
  },
  confirmModal(title, message, onConfirm) {
    ui.openModal(title, `
      <p style="margin:0;color:var(--muted);">${esc(message)}</p>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px;">
        <button class="btn btn-ghost" id="cmCancel">Cancelar</button>
        <button class="btn btn-danger" id="cmOk">Confirmar</button>
      </div>
    `, (body) => {
      body.querySelector("#cmCancel").onclick = () => ui.closeModal();
      body.querySelector("#cmOk").onclick = () => { ui.closeModal(); onConfirm(); };
    });
  },
  applySettings() {
    const { theme, colorPreset, fontSize, zoom } = store.state.settings;
    document.documentElement.setAttribute("data-theme", theme || "dark");
    document.documentElement.setAttribute("data-preset", colorPreset || "cyber-mint");
    document.documentElement.style.setProperty("--font-scale", `${fontSize || 14}px`);
    if (window.electronAPI?.setZoomFactor) window.electronAPI.setZoomFactor(zoom || 1);
    else document.body.style.zoom = String(zoom || 1);
  },
  playRoomEntryAnimation({ room, userName, projectCount, isHost = false }) {
    const ov = document.createElement("div");
    ov.className = "room-entry-overlay";
    ov.innerHTML = `
      <div class="room-entry-card">
        <div class="room-entry-ring">${isHost ? "📡" : "⚡"}</div>
        <div class="room-entry-title">${isHost ? "SALA HOSPEDADA" : "CONECTADO À SALA"}</div>
        <div class="room-entry-sub">${esc(room)} • ${esc(userName)}</div>
        <div style="font-size:13px;color:var(--muted);" id="entryStepMsg">
          ${isHost ? "Servidor WebSocket ativo e aguardando equipe..." : `Sincronizando ${projectCount} projeto(s) do Host...`}
        </div>
        <div class="room-entry-bar"><div class="room-entry-fill"></div></div>
      </div>
    `;
    document.body.appendChild(ov);
    setTimeout(() => {
      const m = ov.querySelector("#entryStepMsg");
      if (m) m.textContent = isHost ? "Sala pronta para receber conexões!" : "Tudo sincronizado em tempo real!";
    }, 800);
    setTimeout(() => {
      ov.classList.add("leaving");
      setTimeout(() => ov.remove(), 420);
    }, 1550);
  },
  openJoinRoomModal() {
    const s = store.state.settings;
    const sess = store.session;
    ui.openModal("⚡ Entrar em Sala Colaborativa", `
      <div class="info-banner">
        Ao conectar, sua visualização local será limpa e preenchida com os dados reais da sala do Host. Se a senha ou endereço estiverem incorretos, o app permanecerá zerado.
      </div>
      <div class="field"><label>Endereço do Host (WebSocket)</label><input type="text" id="jrUrl" value="${esc(s.collabUrl || "ws://localhost:8787")}" placeholder="ws://192.168.0.10:8787"></div>
      <div class="grid-2">
        <div class="field"><label>Nome da Sala</label><input type="text" id="jrRoom" value="${esc(s.collabRoom || "sala-producao")}"></div>
        <div class="field"><label>Senha da Sala (se houver)</label><input type="password" id="jrPass" value="" placeholder="Digite a senha..."></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>Seu Nome na Sala</label><input type="text" id="jrName" value="${esc(sess.name)}"></div>
        <div class="field"><label>Sua Cor</label><input type="color" id="jrColor" value="${esc(sess.color)}" style="height:36px;padding:2px;"></div>
      </div>
      <div id="jrErr" style="color:var(--danger);font-size:12.5px;display:none;"></div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
        <button class="btn btn-ghost" id="jrCancel">Cancelar</button>
        <button class="btn btn-neon" id="jrConnect">Conectar & Sincronizar</button>
      </div>
    `, (body) => {
      body.querySelector("#jrCancel").onclick = () => ui.closeModal();
      const btn = body.querySelector("#jrConnect");
      const errBox = body.querySelector("#jrErr");
      btn.onclick = async () => {
        const url = body.querySelector("#jrUrl").value.trim();
        const room = body.querySelector("#jrRoom").value.trim();
        const password = body.querySelector("#jrPass").value;
        const name = body.querySelector("#jrName").value.trim() || "Convidado";
        const color = body.querySelector("#jrColor").value;

        errBox.style.display = "none";
        btn.disabled = true;
        btn.textContent = "Conectando...";

        store.session.name = name;
        store.session.color = color;
        s.collabUrl = url;
        s.collabRoom = room;

        store.clearProjects();

        const res = await collab.connectToRoom({ url, room, password, isHost: false });
        btn.disabled = false;
        btn.textContent = "Conectar & Sincronizar";

        if (!res.ok) {
          errBox.textContent = `✕ ${res.reason}`;
          errBox.style.display = "block";
          return;
        }

        const incomingProjects = res.state?.projects || [];
        store.state.projects = incomingProjects;
        store.state.activeProjectId = res.state?.activeProjectId || (incomingProjects[0]?.id || null);
        store.state.activeModule = "overview";
        store.save(false, false);

        ui.closeModal();
        ui.playRoomEntryAnimation({ room: res.room, userName: name, projectCount: incomingProjects.length, isHost: false });
      };
    });
  }
};

function openProjectModal(existing = null, defaultTemplate = "blank") {
  const isEdit = Boolean(existing);
  let selectedTpl = defaultTemplate;

  ui.openModal(isEdit ? "Editar Projeto / Evento" : "Novo Projeto / Evento", `
    <div class="field"><label>Nome do Evento / Projeto</label><input type="text" id="npName" value="${esc(existing?.name || "")}" placeholder="Ex: Festival Neon 2027"></div>
    <div class="grid-2">
      <div class="field"><label>Tipo / Formato</label><input type="text" id="npType" value="${esc(existing?.type || "")}" placeholder="Show, Festival, Feira, Corporativo..."></div>
      <div class="field"><label>Data Prevista</label><input type="date" id="npDate" value="${esc(existing?.date || "")}"></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Cidade / Local</label><input type="text" id="npCity" value="${esc(existing?.city || "")}" placeholder="Ex: São Paulo, SP"></div>
      <div class="field"><label>Rótulo do Parceiro Financeiro</label><input type="text" id="npPartner" value="${esc(existing?.partnerLabel || "Parceiro / Terceiro")}"></div>
    </div>

    ${!isEdit ? `
      <div class="field">
        <label>Escolha o Modelo Inicial (Em Branco = 100% zerado)</label>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;" id="npTplGrid">
          ${PROJECT_TEMPLATES.map(t => `
            <button type="button" class="tpl-card ${selectedTpl === t.id ? "selected" : ""}" data-tpl="${t.id}">
              <div style="font-weight:700;font-size:13px;margin-bottom:3px;">${t.icon} ${esc(t.name)}</div>
              <div style="font-size:11.5px;color:var(--muted);line-height:1.4;">${esc(t.description)}</div>
            </button>
          `).join("")}
        </div>
      </div>
    ` : ""}

    <div style="display:flex;justify-content:space-between;gap:8px;margin-top:8px;">
      ${isEdit ? `<button class="btn btn-danger btn-sm" id="npDel">Excluir Projeto</button>` : `<span></span>`}
      <div style="display:flex;gap:8px;">
        <button class="btn btn-ghost" id="npCancel">Cancelar</button>
        <button class="btn btn-neon" id="npSave">${isEdit ? "Salvar" : "Criar Projeto"}</button>
      </div>
    </div>
  `, (body) => {
    body.querySelectorAll("[data-tpl]").forEach(btn => {
      btn.onclick = () => {
        selectedTpl = btn.dataset.tpl;
        body.querySelectorAll("[data-tpl]").forEach(x => x.classList.toggle("selected", x.dataset.tpl === selectedTpl));
      };
    });
    body.querySelector("#npCancel").onclick = () => ui.closeModal();
    const delBtn = body.querySelector("#npDel");
    if (delBtn) {
      delBtn.onclick = () => {
        store.state.projects = store.state.projects.filter(p => p.id !== existing.id);
        store.state.activeProjectId = store.state.projects[0]?.id || null;
        store.save(true);
        ui.closeModal();
        ui.toast("Projeto excluído.");
      };
    }
    body.querySelector("#npSave").onclick = () => {
      const name = body.querySelector("#npName").value.trim();
      if (!name) return ui.toast("Informe o nome do projeto.");
      if (isEdit) {
        existing.name = name;
        existing.type = body.querySelector("#npType").value.trim() || existing.type;
        existing.date = body.querySelector("#npDate").value || existing.date;
        existing.city = body.querySelector("#npCity").value.trim() || existing.city;
        existing.partnerLabel = body.querySelector("#npPartner").value.trim() || "Parceiro / Terceiro";
      } else {
        const proj = createProjectFromTemplate(selectedTpl, {
          name,
          type: body.querySelector("#npType").value.trim(),
          date: body.querySelector("#npDate").value,
          city: body.querySelector("#npCity").value.trim(),
          partnerLabel: body.querySelector("#npPartner").value.trim()
        });
        store.state.projects.unshift(proj);
        store.state.activeProjectId = proj.id;
      }
      store.save(true);
      ui.closeModal();
      ui.toast(isEdit ? "Projeto atualizado!" : `Projeto "${name}" criado!`);
    };
  });
}

function renderEmptyWorkspace(root) {
  root.innerHTML = `
    <div class="card empty-workspace" style="max-width:860px;">
      <div style="font-size:34px;margin-bottom:8px;">✦</div>
      <h2>WORKSPACE ZERADO</h2>
      <p style="color:var(--muted);margin:0 0 20px;">
        Comece um projeto 100% em branco, conecte-se à sala de um Host ou escolha um dos 5 templates didáticos abaixo:
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-bottom:22px;">
        <button class="btn btn-neon" id="emNewBlank">+ Projeto Em Branco (Zero)</button>
        <button class="btn" id="emJoinRoom">⚡ Entrar em Sala (Host)</button>
        <button class="btn btn-ghost" id="emLoadDemo">📦 Pacote Demo Completo (77 ações)</button>
      </div>
      <div class="grid-3" style="text-align:left;">
        ${PROJECT_TEMPLATES.filter(t => t.id !== "blank").map(t => `
          <button type="button" class="tpl-card" data-quick-tpl="${t.id}">
            <div style="font-weight:700;font-size:13.5px;margin-bottom:4px;">${t.icon} ${esc(t.name)}</div>
            <div style="font-size:11.5px;color:var(--muted);line-height:1.45;">${esc(t.description)}</div>
          </button>
        `).join("")}
      </div>
    </div>
  `;
  root.querySelector("#emNewBlank").onclick = () => openProjectModal(null, "blank");
  root.querySelector("#emJoinRoom").onclick = () => ui.openJoinRoomModal();
  root.querySelector("#emLoadDemo").onclick = () => { store.loadDemoPack(); ui.toast("Pacote Demo carregado!"); };
  root.querySelectorAll("[data-quick-tpl]").forEach(btn => {
    btn.onclick = () => openProjectModal(null, btn.dataset.quickTpl);
  });
}

function renderShell() {
  const { projects, layoutProfiles, activeModule } = store.state;
  const sess = store.session;
  const proj = store.getActiveProject();
  const prof = store.getActiveProfile();

  const pSel = document.getElementById("projectSelect");
  if (projects.length) {
    pSel.innerHTML = projects.map(p => `<option value="${p.id}" ${p.id === proj?.id ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    document.getElementById("projectMeta").innerHTML = `<span>${esc(proj.type)}</span><span>${esc(proj.date)}</span>`;
  } else {
    pSel.innerHTML = `<option value="">— Nenhum projeto —</option>`;
    document.getElementById("projectMeta").innerHTML = `<span>Workspace zerado</span><span></span>`;
  }

  const lSel = document.getElementById("layoutProfileSelect");
  lSel.innerHTML = layoutProfiles.map(l => `<option value="${l.id}" ${l.id === prof.id ? "selected" : ""}>${esc(l.name)}</option>`).join("");

  const visibleModules = prof.modules.map(id => MODULE_CATALOG.find(m => m.id === id)).filter(Boolean);
  const counts = proj ? {
    tasks: proj.tasks.length,
    finance: proj.finance.ledger.length,
    crm: proj.crm.length,
    calendar: proj.calendar.length,
    notes: proj.notes.length,
    files: proj.files.length
  } : {};

  const nav = document.getElementById("navList");
  nav.innerHTML = visibleModules.map(m => `
    <button class="nav-item ${activeModule === m.id ? "active" : ""}" data-mod="${m.id}" data-collab-id="nav-${m.id}">
      <span>${m.icon} &nbsp;${m.label}</span>
      ${counts[m.id] !== undefined ? `<span class="nav-pill">${counts[m.id]}</span>` : ""}
    </button>
  `).join("");
  nav.querySelectorAll("[data-mod]").forEach(btn => {
    btn.onclick = () => {
      store.state.activeModule = btn.dataset.mod;
      collab.broadcastModuleChange(btn.dataset.mod);
      document.getElementById("appShell").classList.remove("mobile-open");
      store.save(false);
    };
  });

  const av = document.getElementById("userAvatar");
  av.textContent = (sess.name || "P").slice(0, 1).toUpperCase();
  av.style.background = sess.color || "#00f0b5";
  document.getElementById("userName").textContent = sess.name || "Produtor(a)";

  const modMeta = MODULE_CATALOG.find(m => m.id === activeModule) || MODULE_CATALOG[0];
  document.getElementById("pageTitle").textContent = modMeta.label;
  document.getElementById("pageSubtitle").textContent = proj ? `${proj.name}${proj.city ? " • " + proj.city : ""}` : "Nenhum projeto ativo";

  const topBtn = document.getElementById("btnTopAction");
  if (!proj && activeModule !== "settings") {
    topBtn.textContent = "+ Novo Projeto";
    topBtn.onclick = () => openProjectModal(null, "blank");
  } else {
    const actionMap = {
      overview: ["+ Nova Tarefa", () => openTaskModal(ui)],
      team: ["+ Novo Grupo Chat", () => openNewGroupModal(ui)],
      tasks: ["+ Nova Tarefa", () => openTaskModal(ui)],
      finance: ["+ Novo Lançamento", () => openNewFinanceModal(ui)],
      crm: ["+ Novo Contato", () => openCrmModal(ui)],
      calendar: ["+ Novo Marco", () => openNewCalEventModal(ui)],
      notes: ["+ Nova Nota", () => createNewNote(ui)],
      files: ["+ Novo Arquivo/Link", () => openNewFileModal(ui)],
      tags: ["+ Nova Tag", () => openNewTagModal(ui)],
      ai: ["+ Nova Tarefa", () => openTaskModal(ui)],
      settings: ["+ Novo Projeto", () => openProjectModal(null, "blank")]
    };
    const [lbl, fn] = actionMap[activeModule] || ["+ Novo Projeto", () => openProjectModal(null, "blank")];
    topBtn.textContent = lbl;
    topBtn.onclick = fn;
  }

  const root = document.getElementById("moduleRoot");
  if (activeModule === "settings") renderSettings(root, ui, appInfo, updaterState);
  else if (!proj) renderEmptyWorkspace(root);
  else if (activeModule === "overview") renderOverview(root, ui);
  else if (activeModule === "team") renderTeam(root, ui);
  else if (activeModule === "tags") renderTags(root, ui);
  else if (activeModule === "ai") renderAiChat(root, ui, appInfo);
  else if (activeModule === "tasks") renderTasks(root, ui);
  else if (activeModule === "finance") renderFinance(root, ui);
  else if (activeModule === "crm") renderCrm(root, ui);
  else if (activeModule === "calendar") renderCalendar(root, ui);
  else if (activeModule === "notes") renderNotes(root, ui);
  else if (activeModule === "files") renderFiles(root, ui);

  collab.renderHighlights();
}

document.getElementById("projectSelect").onchange = (e) => { if (e.target.value) { store.state.activeProjectId = e.target.value; store.save(false); } };
document.getElementById("layoutProfileSelect").onchange = (e) => { store.state.activeProfileId = e.target.value; store.save(false); };
document.getElementById("btnNewProject").onclick = () => openProjectModal(null, "blank");
document.getElementById("btnEditProject").onclick = () => { const p = store.getActiveProject(); if (p) openProjectModal(p); else ui.toast("Crie um projeto primeiro."); };
document.getElementById("btnOpenLogin").onclick = () => { store.state.activeModule = "settings"; store.save(false); };
document.getElementById("btnTestCollabTop").onclick = () => ui.openJoinRoomModal();
document.getElementById("btnQuickTheme").onclick = () => {
  store.state.settings.theme = store.state.settings.theme === "dark" ? "light" : "dark";
  ui.applySettings();
  initMentionsEngine();
  store.save(false);
};
document.getElementById("btnToggleSidebar").onclick = () => {
  const shell = document.getElementById("appShell");
  if (window.innerWidth <= 860) shell.classList.toggle("mobile-open");
  else shell.classList.toggle("sidebar-collapsed");
};
document.getElementById("btnCloseSidebar").onclick = () => document.getElementById("appShell").classList.remove("mobile-open");
document.getElementById("btnCloseModal").onclick = () => ui.closeModal();
document.getElementById("modalBackdrop").onclick = (e) => { if (e.target.id === "modalBackdrop") ui.closeModal(); };

store.subscribe((_state, shouldBroadcast, silent) => {
  if (!silent) renderShell();
  if (shouldBroadcast) collab.broadcastProjects();
});

let peerMenuEl = null;
function closePeerMenu() { if (peerMenuEl) { peerMenuEl.remove(); peerMenuEl = null; } }
document.addEventListener("click", (e) => {
  if (peerMenuEl && !peerMenuEl.contains(e.target) && !e.target.closest(".peer-chip")) closePeerMenu();
});

function navigateToPeer(peer) {
  if (!peer) return;
  const targetMod = peer.module || "overview";
  if (store.state.activeModule !== targetMod) {
    store.state.activeModule = targetMod;
    store.save(false);
  }
  setTimeout(() => {
    if (peer.targetId) {
      const el = document.querySelector(`[data-collab-id="${CSS.escape(peer.targetId)}"]`);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.add("collab-ping");
        setTimeout(() => el.classList.remove("collab-ping"), 1500);
      }
    }
    ui.toast(`Visualizando onde ${peer.user?.name || "Colab"} está (${targetMod}).`);
  }, 80);
}

collab.init({
  onPeersChange: (peers, wsOn, room) => {
    const strip = document.getElementById("peersStrip");
    strip.innerHTML = peers.map(p => {
      const modLabel = MODULE_CATALOG.find(m => m.id === p.module)?.label || p.module || "Navegando";
      return `
        <div class="peer-chip-wrap">
          <div class="peer-chip" data-peer-click="${esc(p.id)}" style="background:${p.user?.color || "#ff2a85"}">${(p.user?.name || "C").slice(0, 1).toUpperCase()}</div>
          <div class="peer-tooltip">
            <strong>${esc(p.user?.name || "Colaborador")}</strong>
            <div style="color:var(--neon-cyan);margin-top:2px;">📍 Aba: ${esc(modLabel)}</div>
            <div style="color:var(--muted);font-size:10.5px;margin-top:2px;">${p.selectionText ? `Sel: "${esc(p.selectionText)}"` : (p.targetId ? `Foco: ${esc(p.targetId)}` : "Online na sala")}</div>
            <div style="color:var(--muted);font-size:10px;margin-top:4px;">Clique para opções ▾</div>
          </div>
        </div>
      `;
    }).join("");

    strip.querySelectorAll("[data-peer-click]").forEach(chip => {
      chip.onclick = (e) => {
        e.stopPropagation();
        closePeerMenu();
        const peer = collab.peers.get(chip.dataset.peerClick);
        if (!peer) return;
        const rect = chip.getBoundingClientRect();
        peerMenuEl = document.createElement("div");
        peerMenuEl.className = "peer-action-menu glass-strong";
        peerMenuEl.style.top = `${rect.bottom + 8}px`;
        peerMenuEl.style.left = `${Math.max(10, Math.min(window.innerWidth - 230, rect.left - 140))}px`;
        peerMenuEl.innerHTML = `
          <div style="font-size:12px;font-weight:700;padding:2px 6px;border-bottom:1px solid var(--border);margin-bottom:3px;">${esc(peer.user?.name || "Colaborador")}</div>
          <button class="btn btn-sm btn-neon" id="pmGoPeer">👁 Ir até onde está</button>
          <button class="btn btn-sm" id="pmChatPeer">✉ Chat Privado (DM)</button>
        `;
        document.body.appendChild(peerMenuEl);
        peerMenuEl.querySelector("#pmGoPeer").onclick = () => { closePeerMenu(); navigateToPeer(peer); };
        peerMenuEl.querySelector("#pmChatPeer").onclick = () => { closePeerMenu(); openDirectChatWith(peer.user?.name); };
      };
    });

    document.getElementById("collabStatusText").innerHTML = wsOn
      ? `<span class="dot"></span> Sala: ${esc(room)} • ${peers.length + 1} online`
      : `<span class="dot" style="background:var(--muted);box-shadow:none;"></span> Offline (local)`;
  },
  onRemoteState: (remoteProjects, activePid) => {
    store.state.projects = remoteProjects;
    if (activePid) store.state.activeProjectId = activePid;
    else if (remoteProjects.length && !store.state.activeProjectId) store.state.activeProjectId = remoteProjects[0].id;
    store.save(false, false);
  },
  onNavigateToPeer: navigateToPeer,
  onRemoteTaskEdit: (patch) => applyRemoteCoedit(patch),
  onAiEvent: (msg) => handleIncomingAiEvent(msg)
});

async function bootstrap() {
  setBootProgress(40, "Aplicando tema e preferências...");
  ui.applySettings();
  initMentionsEngine();
  if (window.electronAPI) {
    setBootProgress(68, "Conectando motor Electron & API Local...");
    appInfo = await window.electronAPI.getInfo();
    window.electronAPI.onUpdaterStatus((st) => {
      updaterState = st;
      if (st.state === "available" || st.state === "downloaded") ui.toast(st.message);
      if (store.state.activeModule === "settings") renderShell();
    });
    if (window.electronAPI.onAgentRequest) {
      window.electronAPI.onAgentRequest(({ reqId, action, payload }) => {
        const result = executeAgentAction(action, payload);
        window.electronAPI.sendAgentResponse(reqId, result);
      });
    }
    if (store.state.settings.autoUpdate && appInfo.isPackaged) {
      window.electronAPI.checkUpdates();
    }
  }
  setBootProgress(90, "Renderizando workspace...");
  renderShell();
  finishBootSplash();
  if (!store.state.onboardingDone && !store.session.isCleanWindow) {
    setTimeout(() => openOnboardingModal(), 500);
  }
}

function openOnboardingModal() {
  const s = store.state.settings;
  const u = store.state.user;
  let chosenPreset = s.colorPreset || "cyber-mint";
  let chosenTheme = s.theme || "dark";

  ui.openModal("✦ Bem-vindo ao STAGE//OS — Configurar Perfil", `
    <div class="info-banner">
      Configure rapidamente como você aparece na equipe e o visual do app. Você pode alterar tudo depois em <strong>Configurações</strong>.
    </div>
    <div class="grid-2">
      <div class="field"><label>Seu Nome</label><input type="text" id="obName" value="${esc(u.name === "Produtor(a)" ? "" : u.name)}" placeholder="Ex: Dy Fuchs"></div>
      <div class="field"><label>Sua Cor na Equipe</label><input type="color" id="obColor" value="${esc(u.color || "#00f0b5")}" style="height:38px;padding:2px;"></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Modo Visual</label>
        <select id="obTheme">
          <option value="dark" ${chosenTheme === "dark" ? "selected" : ""}>Dark Neon</option>
          <option value="light" ${chosenTheme === "light" ? "selected" : ""}>Light Claro</option>
        </select>
      </div>
      <div class="field"><label>Perfil de Módulos</label>
        <select id="obProf">
          ${store.state.layoutProfiles.map(l => `<option value="${esc(l.id)}" ${l.id === store.state.activeProfileId ? "selected" : ""}>${esc(l.name)}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="field">
      <label>Preset de Cores</label>
      <div class="preset-swatch-grid">
        ${COLOR_PRESETS.map(pr => `
          <button type="button" class="preset-pill ${chosenPreset === pr.id ? "active" : ""}" data-ob-preset="${pr.id}">
            <span class="preset-dot" style="background:linear-gradient(135deg,${pr.c1},${pr.c2});"></span>
            ${esc(pr.name)}
          </button>
        `).join("")}
      </div>
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px;">
      <button type="button" class="btn btn-ghost" id="obSkip">Pular por enquanto (Skip)</button>
      <button type="button" class="btn btn-neon" id="obSave">Salvar e Começar ✦</button>
    </div>
  `, (body) => {
    body.querySelectorAll("[data-ob-preset]").forEach(btn => {
      btn.onclick = () => {
        chosenPreset = btn.dataset.obPreset;
        s.colorPreset = chosenPreset;
        ui.applySettings();
        body.querySelectorAll("[data-ob-preset]").forEach(x => x.classList.toggle("active", x.dataset.obPreset === chosenPreset));
      };
    });
    body.querySelector("#obTheme").onchange = (e) => {
      chosenTheme = e.target.value;
      s.theme = chosenTheme;
      ui.applySettings();
    };
    body.querySelector("#obSkip").onclick = () => {
      store.state.onboardingDone = true;
      store.save(false);
      ui.closeModal();
    };
    body.querySelector("#obSave").onclick = () => {
      const name = body.querySelector("#obName").value.trim() || "Produtor(a)";
      const color = body.querySelector("#obColor").value || "#00f0b5";
      store.state.user.name = name;
      store.state.user.color = color;
      store.session.name = name;
      store.session.color = color;
      store.state.activeProfileId = body.querySelector("#obProf").value;
      store.state.onboardingDone = true;
      store.save(false);
      ui.closeModal();
      ui.toast(`Bem-vindo(a), ${name}!`);
    };
  });
}


bootstrap();
