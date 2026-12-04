import { store } from "./store.js";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

class CollabEngine {
  constructor() {
    this.ws = null;
    this.peers = new Map(); // peerId -> { user, targetId, selectionText, module, ts, cursor: { rx, ry, ts } }
    this.remoteWindows = new Map(); // peerId -> { user, taskId, title, status, priority, phases, owners, tags, notes, minimized, x, y }
    this.connectedWs = false;
    this.currentRoom = "";
    this.overlay = null;
    this.cursorLayer = null;
    this.remoteWinLayer = null;
    this.hubRoot = null;
    this.hubMenuOpen = false;
    this.hubPos = { right: 26, bottom: 24, left: null, top: null };
    this.onPeersChange = null;
    this.onRemoteState = null;
    this.onNavigateToPeer = null;
    this.onRemoteTaskEdit = null;
    this.onAiEvent = null;
    this.lastLocalFocus = { targetId: null, selectionText: "", module: "overview", ts: 0 };
    this.lastLocalWindow = null;
    this.lastCursorEmit = 0;
  }

  getMe() {
    return {
      id: store.session.sessionId,
      name: store.session.name,
      color: store.session.color
    };
  }

  getMyBot() {
    const s = store.state.settings;
    const pol = s.botPolicy || {};
    const customName = (pol.botName || "").trim();
    return {
      id: `bot-${store.session.sessionId}`,
      name: customName || `Bot de ${store.session.name}`,
      ownerId: store.session.sessionId,
      ownerName: store.session.name,
      ownerColor: store.session.color,
      model: s.aiModel || "combo1",
      enabled: pol.enabled !== false,
      accessMode: pol.accessMode || "all",
      allowOthersInGeneral: pol.allowOthersInGeneral !== false,
      allowOthersPrivate: pol.allowOthersPrivate !== false,
      allowOthersExecuteActions: Boolean(pol.allowOthersExecuteActions),
      autoRespondGeneral: Boolean(pol.autoRespondGeneral)
    };
  }

  broadcastBotInfo() {
    if (!this.connectedWs) return;
    this.send({ type: "bot-announce", user: this.getMe(), bot: this.getMyBot() });
  }

  getPrefs() {
    return store.state.settings.collabPrefs || {
      showHighlights: true,
      showTextSelection: true,
      showCursors: true,
      showRemoteWindows: true,
      mutedPeers: {}
    };
  }

  isPeerMuted(peerId) {
    return Boolean(this.getPrefs().mutedPeers?.[peerId]);
  }

  init({ onPeersChange, onRemoteState, onNavigateToPeer, onRemoteTaskEdit, onAiEvent }) {
    this.overlay = document.getElementById("collabOverlay");
    this.remoteWinLayer = document.getElementById("remoteWindowsLayer");
    this.hubRoot = document.getElementById("collabHubRoot");

    this.cursorLayer = document.createElement("div");
    this.cursorLayer.id = "collabCursorLayer";
    this.cursorLayer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2100;";
    document.body.appendChild(this.cursorLayer);

    this.onPeersChange = onPeersChange;
    this.onRemoteState = onRemoteState;
    this.onNavigateToPeer = onNavigateToPeer;
    this.onRemoteTaskEdit = onRemoteTaskEdit;
    this.onAiEvent = onAiEvent;

    this.bindLocalTracking();
    this.renderHub();

    window.addEventListener("resize", () => this.renderHighlights());
    document.addEventListener("scroll", () => this.renderHighlights(), true);
    window.addEventListener("beforeunload", () => this.send({ type: "leave", peerId: store.session.sessionId }));

    setInterval(() => this.tickExpiry(), 1000);
  }

  tickExpiry() {
    const now = Date.now();
    const ttlMs = (Number(store.state.settings.highlightTimeoutSec) || 30) * 1000;
    let hlChanged = false;
    let curChanged = false;
    for (const [id, p] of this.peers.entries()) {
      if (p.targetId && now - (p.ts || 0) >= ttlMs) {
        p.targetId = null;
        p.selectionText = "";
        hlChanged = true;
      }
      if (p.cursor && now - p.cursor.ts > 12000) {
        p.cursor = null;
        curChanged = true;
      }
    }
    if (hlChanged) this.renderHighlights();
    if (curChanged) this.renderCursors();
  }

  disconnect() {
    if (this.ws) { try { this.ws.close(); } catch {} this.ws = null; }
    this.connectedWs = false;
    this.currentRoom = "";
    this.peers.clear();
    this.remoteWindows.clear();
    this.notifyPeers();
    this.renderHighlights();
    this.renderCursors();
    this.renderRemoteWindows();
    this.renderHub();
  }

  connectToRoom({ url, room, password = "", isHost = false }) {
    return new Promise((resolve) => {
      this.disconnect();
      if (!url || !/^wss?:\/\//i.test(url)) return resolve({ ok: false, reason: "Endereço WebSocket inválido (use ws://IP:8787)." });
      if (!room) return resolve({ ok: false, reason: "Informe o nome da sala." });

      let settled = false;
      const done = (res) => { if (!settled) { settled = true; resolve(res); } };
      const timeout = setTimeout(() => {
        if (!settled) { this.disconnect(); done({ ok: false, reason: "Tempo esgotado. Verifique se o Host está ativo." }); }
      }, 6000);

      try {
        const ws = new WebSocket(url);
        this.ws = ws;
        ws.onopen = () => {
          this.lastLocalFocus.module = store.state.activeModule;
          ws.send(JSON.stringify({
            type: "join",
            senderId: store.session.sessionId,
            room,
            password,
            isHost,
            user: this.getMe(),
            bot: this.getMyBot(),
            focus: this.lastLocalFocus,
            windowState: this.lastLocalWindow,
            state: isHost ? { projects: store.state.projects, activeProjectId: store.state.activeProjectId } : null
          }));
        };
        ws.onmessage = (ev) => {
          let msg;
          try { msg = JSON.parse(ev.data); } catch { return; }
          if (msg.type === "join-error") {
            clearTimeout(timeout);
            this.disconnect();
            done({ ok: false, reason: msg.reason || "Acesso negado." });
            return;
          }
          if (msg.type === "join-ok") {
            clearTimeout(timeout);
            this.connectedWs = true;
            this.currentRoom = msg.room;
            store.session.loggedIn = true;
            this.notifyPeers();
            this.renderHub();
            done({ ok: true, room: msg.room, state: msg.state });
            return;
          }
          this.handleMessage(msg);
        };
        ws.onerror = () => { clearTimeout(timeout); this.disconnect(); done({ ok: false, reason: "Não foi possível conectar ao servidor WebSocket." }); };
        ws.onclose = () => {
          if (!settled) { clearTimeout(timeout); done({ ok: false, reason: "Conexão encerrada pelo servidor." }); }
          this.connectedWs = false;
          this.currentRoom = "";
          this.peers.clear();
          this.remoteWindows.clear();
          this.notifyPeers();
          this.renderHighlights();
          this.renderCursors();
          this.renderRemoteWindows();
          this.renderHub();
        };
      } catch (err) {
        clearTimeout(timeout);
        done({ ok: false, reason: err?.message || "Erro ao abrir conexão." });
      }
    });
  }

  send(payload) {
    if (this.ws && this.ws.readyState === 1) {
      try { this.ws.send(JSON.stringify({ ...payload, senderId: store.session.sessionId })); } catch {}
    }
  }

  broadcastProjects() {
    if (!this.connectedWs) return;
    this.send({ type: "sync-projects", projects: store.state.projects, activeProjectId: store.state.activeProjectId });
  }

  broadcastModuleChange(modId) {
    this.lastLocalFocus.module = modId;
    if (!this.connectedWs) return;
    this.send({ type: "focus", user: this.getMe(), targetId: this.lastLocalFocus.targetId, selectionText: this.lastLocalFocus.selectionText, module: modId, ts: Date.now() });
  }

  broadcastWindowState(winState) {
    this.lastLocalWindow = winState;
    if (!this.connectedWs) return;
    if (!winState) this.send({ type: "window-close", user: this.getMe() });
    else this.send({ type: "window-update", user: this.getMe(), windowState: winState });
  }

  broadcastTeamPermChange(role, perms) {
    if (!this.connectedWs) return;
    this.send({ type: "team-perm-change", role, perms });
  }

  broadcastTeamRoleAssign(memberId, role) {
    if (!this.connectedWs) return;
    this.send({ type: "team-role-assign", memberId, role });
  }

  ensurePeer(senderId, user) {
    let p = this.peers.get(senderId);
    if (!p) {
      p = { id: senderId, user, targetId: null, selectionText: "", module: "overview", ts: Date.now(), cursor: null };
      this.peers.set(senderId, p);
    } else if (user) p.user = user;
    return p;
  }

  handleMessage(msg) {
    if (!msg || msg.senderId === store.session.sessionId) return;

    if (msg.type === "join" && msg.user) {
      const p = this.ensurePeer(msg.senderId, msg.user);
      if (msg.focus) {
        p.targetId = msg.focus.targetId || null;
        p.selectionText = msg.focus.selectionText || "";
        p.module = msg.focus.module || p.module;
        p.ts = msg.focus.ts || Date.now();
      }
      if (msg.windowState) this.upsertRemoteWindow(msg.senderId, msg.user, msg.windowState);
      if (msg.bot) p.bot = msg.bot;
      this.send({ type: "hello", user: this.getMe(), bot: this.getMyBot(), focus: this.lastLocalFocus, windowState: this.lastLocalWindow });
      this.notifyPeers();
      this.renderHighlights();
      this.renderRemoteWindows();
      this.renderHub();
    } else if (msg.type === "hello" && msg.user) {
      const p = this.ensurePeer(msg.senderId, msg.user);
      if (msg.focus) {
        p.targetId = msg.focus.targetId || null;
        p.selectionText = msg.focus.selectionText || "";
        p.module = msg.focus.module || p.module;
        p.ts = msg.focus.ts || Date.now();
      }
      if (msg.bot) p.bot = msg.bot;
      if (msg.windowState) this.upsertRemoteWindow(msg.senderId, msg.user, msg.windowState);
      this.notifyPeers();
      this.renderHighlights();
      this.renderRemoteWindows();
      this.renderHub();
    } else if (msg.type === "bot-announce" && msg.bot) {
      const p = this.ensurePeer(msg.senderId, msg.user);
      p.bot = msg.bot;
      this.notifyPeers();
      if (this.onAiEvent) this.onAiEvent(msg);
    } else if (msg.type && msg.type.startsWith("ai-")) {
      if (this.onAiEvent) this.onAiEvent(msg);
    } else if (msg.type === "leave") {
      this.peers.delete(msg.peerId || msg.senderId);
      this.remoteWindows.delete(msg.peerId || msg.senderId);
      this.notifyPeers();
      this.renderHighlights();
      this.renderCursors();
      this.renderRemoteWindows();
      this.renderHub();
    } else if (msg.type === "focus") {
      const p = this.ensurePeer(msg.senderId, msg.user);
      p.targetId = msg.targetId || null;
      p.selectionText = msg.selectionText || "";
      if (msg.module) p.module = msg.module;
      p.ts = msg.ts || Date.now();
      this.notifyPeers();
      this.renderHighlights();
    } else if (msg.type === "cursor") {
      const p = this.ensurePeer(msg.senderId, msg.user);
      p.cursor = { rx: msg.rx, ry: msg.ry, ts: Date.now() };
      this.renderCursors();
    } else if (msg.type === "window-update" && msg.windowState) {
      this.ensurePeer(msg.senderId, msg.user);
      this.upsertRemoteWindow(msg.senderId, msg.user, msg.windowState);
      this.renderRemoteWindows();
      this.renderHub();
    } else if (msg.type === "window-coedit" && msg.patch) {
      // Another user co-edited our open floating task editor!
      if (this.onRemoteTaskEdit) this.onRemoteTaskEdit(msg.patch);
      const rw = this.remoteWindows.get(msg.ownerPeerId);
      if (rw) { Object.assign(rw, msg.patch); this.renderRemoteWindows(); }
    } else if (msg.type === "window-close") {
      this.remoteWindows.delete(msg.senderId);
      this.renderRemoteWindows();
      this.renderHub();
    } else if (msg.type === "sync-projects" && Array.isArray(msg.projects)) {
      if (this.onRemoteState) this.onRemoteState(msg.projects, msg.activeProjectId);
    } else if (msg.type === "team-perm-change" && msg.role && msg.perms) {
      // Handle permission matrix changes from another peer
      const proj = store.getActiveProject();
      if (proj && proj.team) {
        proj.team.roles = proj.team.roles || { admin: {}, member: {}, viewer: {} };
        proj.team.roles[msg.role] = { ...proj.team.roles[msg.role], ...msg.perms };
        store.save(false, true);
        if (this.onTeamPermChange) this.onTeamPermChange(msg.role, msg.perms);
      }
    } else if (msg.type === "team-role-assign" && msg.memberId && msg.role) {
      // Handle role assignment changes from another peer
      const proj = store.getActiveProject();
      if (proj && proj.team && proj.team.members) {
        const member = proj.team.members.find(m => m.id === msg.memberId);
        if (member) {
          member.role = msg.role;
          store.save(false, true);
          if (this.onTeamRoleAssign) this.onTeamRoleAssign(msg.memberId, msg.role);
        }
      }
    }
  }

  upsertRemoteWindow(peerId, user, ws) {
    const prev = this.remoteWindows.get(peerId);
    this.remoteWindows.set(peerId, {
      user,
      ...ws,
      minimized: prev ? prev.minimized : false,
      x: prev?.x ?? (80 + (this.remoteWindows.size * 28) % 180),
      y: prev?.y ?? (90 + (this.remoteWindows.size * 24) % 140)
    });
  }

  jumpToPeer(peerId) {
    const peer = this.peers.get(peerId);
    if (!peer) return;
    if (this.onNavigateToPeer) this.onNavigateToPeer(peer);
  }

  bindLocalTracking() {
    const emitFocus = (el, selectionText = "") => {
      if (!this.connectedWs) return;
      const node = el?.closest?.("[data-collab-id]");
      const targetId = node ? node.getAttribute("data-collab-id") : null;
      if (!targetId) return;
      const now = Date.now();
      this.lastLocalFocus = { targetId, selectionText, module: store.state.activeModule, ts: now };
      this.send({ type: "focus", user: this.getMe(), targetId, selectionText, module: store.state.activeModule, ts: now });
    };

    const readTextSelection = () => {
      const active = document.activeElement;
      if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
        try {
          const s = active.selectionStart, e = active.selectionEnd;
          if (typeof s === "number" && typeof e === "number" && e > s) {
            return { el: active, text: active.value.slice(s, e).trim().slice(0, 32) };
          }
        } catch {}
      }
      const sel = window.getSelection();
      const txt = sel ? sel.toString().trim() : "";
      if (txt.length > 0 && sel.anchorNode) {
        const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
        return { el, text: txt.slice(0, 32) };
      }
      return null;
    };

    document.addEventListener("focusin", (e) => {
      const selInfo = readTextSelection();
      if (selInfo) emitFocus(selInfo.el, selInfo.text);
      else emitFocus(e.target, "");
    });
    document.addEventListener("mouseup", (e) => {
      const selInfo = readTextSelection();
      if (selInfo) emitFocus(selInfo.el, selInfo.text);
      else {
        const node = e.target?.closest?.("[data-collab-id]");
        if (node) {
          const tid = node.getAttribute("data-collab-id");
          if (tid !== this.lastLocalFocus.targetId || !this.lastLocalFocus.selectionText) emitFocus(node, "");
        }
      }
    });
    document.addEventListener("keyup", () => {
      const selInfo = readTextSelection();
      if (selInfo) emitFocus(selInfo.el, selInfo.text);
    });
    document.addEventListener("mousemove", (e) => {
      if (!this.connectedWs) return;
      const now = Date.now();
      if (now - this.lastCursorEmit < 40) return;
      this.lastCursorEmit = now;
      this.send({
        type: "cursor",
        user: this.getMe(),
        rx: e.clientX / Math.max(1, window.innerWidth),
        ry: e.clientY / Math.max(1, window.innerHeight)
      });
    });
  }

  notifyPeers() {
    if (this.onPeersChange) this.onPeersChange(Array.from(this.peers.values()), this.connectedWs, this.currentRoom);
  }

  renderHighlights() {
    if (!this.overlay) return;
    this.overlay.innerHTML = "";
    const prefs = this.getPrefs();
    if (!prefs.showHighlights) return;

    const now = Date.now();
    const ttlMs = (Number(store.state.settings.highlightTimeoutSec) || 30) * 1000;
    const winners = new Map();

    for (const [peerId, peer] of this.peers.entries()) {
      if (!peer.targetId || this.isPeerMuted(peerId)) continue;
      if (now - (peer.ts || 0) >= ttlMs) continue;
      const prev = winners.get(peer.targetId);
      if (!prev || (peer.ts || 0) >= (prev.ts || 0)) winners.set(peer.targetId, peer);
    }

    for (const [targetId, peer] of winners.entries()) {
      const el = document.querySelector(`[data-collab-id="${CSS.escape(targetId)}"]`);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      const color = peer.user?.color || "#ff2a85";
      const ring = document.createElement("div");
      ring.className = "collab-ring";
      ring.style.left = `${rect.left - 2}px`;
      ring.style.top = `${rect.top - 2}px`;
      ring.style.width = `${rect.width + 4}px`;
      ring.style.height = `${rect.height + 4}px`;
      ring.style.border = `2px solid ${color}`;
      ring.style.background = `${color}22`;

      const badge = document.createElement("div");
      badge.className = "collab-badge";
      badge.style.background = color;
      badge.textContent = (prefs.showTextSelection && peer.selectionText)
        ? `${peer.user?.name || "Colab"}: "${peer.selectionText}"`
        : (peer.user?.name || "Colab");

      ring.appendChild(badge);
      this.overlay.appendChild(ring);
    }
  }

  renderCursors() {
    if (!this.cursorLayer) return;
    this.cursorLayer.innerHTML = "";
    const prefs = this.getPrefs();
    if (!prefs.showCursors) return;

    const now = Date.now();
    for (const [peerId, peer] of this.peers.entries()) {
      if (this.isPeerMuted(peerId) || !peer.cursor || now - peer.cursor.ts > 12000) continue;
      const x = Math.round(peer.cursor.rx * window.innerWidth);
      const y = Math.round(peer.cursor.ry * window.innerHeight);
      const color = peer.user?.color || "#ff2a85";

      const wrap = document.createElement("div");
      wrap.className = "collab-cursor";
      wrap.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      wrap.innerHTML = `
        <svg viewBox="0 0 24 24" fill="${color}" stroke="#05080d" stroke-width="1.8">
          <path d="M4 2 L20 11 L12.5 13 L9.5 21 Z"/>
        </svg>
        <span class="collab-cursor-tag" style="background:${color};">${esc((peer.user?.name || "Colab").slice(0, 14))}</span>
      `;
      this.cursorLayer.appendChild(wrap);
    }
  }

  renderRemoteWindows() {
    if (!this.remoteWinLayer) return;
    this.remoteWinLayer.innerHTML = "";
    const prefs = this.getPrefs();
    if (!prefs.showRemoteWindows) return;

    for (const [peerId, rw] of this.remoteWindows.entries()) {
      if (this.isPeerMuted(peerId) || rw.minimized) continue;
      const color = rw.user?.color || "#a855f7";
      const box = document.createElement("div");
      box.className = "remote-float";
      box.style.left = `${rw.x}px`;
      box.style.top = `${rw.y}px`;
      box.style.borderColor = color;

      box.innerHTML = `
        <div class="remote-float-head" style="background:${color}22;">
          <span>✎ Co-editando com ${esc(rw.user?.name || "Colab")} (${esc(rw.taskId || "Tarefa")})</span>
          <div style="display:flex;gap:4px;">
            <button class="icon-btn" style="width:24px;height:24px;font-size:12px;" data-rmin="${esc(peerId)}" title="Minimizar para bolinha">−</button>
          </div>
        </div>
        <div class="remote-float-body">
          <input type="text" data-rc-title="${esc(peerId)}" value="${esc(rw.title || "")}" placeholder="Título da tarefa..." style="font-weight:700;padding:6px 8px;">
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <select data-rc-prio="${esc(peerId)}" style="padding:5px 8px;font-size:12px;">
              ${["Crítica","Alta","Média","Baixa"].map(p => `<option ${(rw.priority || "Média") === p ? "selected" : ""}>${p}</option>`).join("")}
            </select>
            <select data-rc-status="${esc(peerId)}" style="padding:5px 8px;font-size:12px;">
              ${[["backlog","Backlog"],["todo","A Fazer"],["doing","Em Andamento"],["review","Revisão"],["done","Concluído"]].map(([id,lbl]) => `<option value="${id}" ${(rw.status || "todo") === id ? "selected" : ""}>${lbl}</option>`).join("")}
            </select>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;">
            ${(rw.phases || []).map(ph => `<span class="chip chip-blue">${esc(ph)}</span>`).join("")}
            ${(rw.owners || []).map(o => `<span class="chip chip-cyan">👤 ${esc(o)}</span>`).join("")}
            ${(rw.tags || []).map(tg => `<span class="chip chip-purple">#${esc(tg)}</span>`).join("")}
          </div>
          <textarea data-rc-notes="${esc(peerId)}" rows="5" style="min-height:90px;font-size:12.5px;line-height:1.5;" placeholder="Edite a descrição junto em tempo real...">${esc(rw.notes || "")}</textarea>
        </div>
      `;

      const emitCoedit = (patch) => {
        Object.assign(rw, patch);
        this.send({ type: "window-coedit", ownerPeerId: peerId, patch: { taskId: rw.taskId, ...patch } });
        // Also apply directly to local project task if it exists
        const proj = store.getActiveProject();
        const t = proj?.tasks?.find(x => x.id === rw.taskId);
        if (t) {
          Object.assign(t, patch);
          if (patch.status) t.done = (patch.status === "done");
          store.save(true, true);
        }
      };

      box.querySelector(`[data-rc-title="${CSS.escape(peerId)}"]`).oninput = (e) => emitCoedit({ title: e.target.value });
      box.querySelector(`[data-rc-prio="${CSS.escape(peerId)}"]`).onchange = (e) => emitCoedit({ priority: e.target.value });
      box.querySelector(`[data-rc-status="${CSS.escape(peerId)}"]`).onchange = (e) => emitCoedit({ status: e.target.value });
      box.querySelector(`[data-rc-notes="${CSS.escape(peerId)}"]`).oninput = (e) => emitCoedit({ notes: e.target.value });

      const head = box.querySelector(".remote-float-head");
      head.onmousedown = (e) => {
        if (e.target.closest("button")) return;
        const rect = box.getBoundingClientRect();
        const offX = e.clientX - rect.left, offY = e.clientY - rect.top;
        const onMove = (ev) => {
          rw.x = Math.max(0, Math.min(window.innerWidth - 100, ev.clientX - offX));
          rw.y = Math.max(0, Math.min(window.innerHeight - 60, ev.clientY - offY));
          box.style.left = `${rw.x}px`;
          box.style.top = `${rw.y}px`;
        };
        const onUp = () => { document.removeEventListener("mousemove", onMove); document.removeEventListener("mouseup", onUp); };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
      };

      box.querySelector("[data-rmin]").onclick = () => {
        rw.minimized = true;
        this.renderRemoteWindows();
        this.renderHub();
      };

      this.remoteWinLayer.appendChild(box);
    }
  }

  renderHub() {
    if (!this.hubRoot) return;
    const prefs = this.getPrefs();
    const peersArr = Array.from(this.peers.entries());
    const minimizedWins = Array.from(this.remoteWindows.entries()).filter(([pid, rw]) => rw.minimized && !this.isPeerMuted(pid));

    const posStyle = this.hubPos.left !== null
      ? `left:${this.hubPos.left}px;top:${this.hubPos.top}px;right:auto;bottom:auto;`
      : `right:${this.hubPos.right}px;bottom:${this.hubPos.bottom}px;`;

    this.hubRoot.innerHTML = `
      <div class="collab-hub-dock" id="collabHubDock" style="${posStyle}">
        <div class="hub-menu glass-strong ${this.hubMenuOpen ? "open" : ""}" id="hubMenu">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <strong style="font-family:var(--font-display);font-size:13px;">⚡ HUB MULTIPLAYER</strong>
            <span class="chip ${this.connectedWs ? "chip-cyan" : ""}">${this.connectedWs ? esc(this.currentRoom) : "Offline"}</span>
          </div>

          <label class="hub-row"><span>Highlights da equipe</span><input type="checkbox" id="hpHl" ${prefs.showHighlights ? "checked" : ""}></label>
          <label class="hub-row"><span>Seleções de texto</span><input type="checkbox" id="hpTxt" ${prefs.showTextSelection ? "checked" : ""}></label>
          <label class="hub-row"><span>Cursores (Mouse)</span><input type="checkbox" id="hpCur" ${prefs.showCursors ? "checked" : ""}></label>
          <label class="hub-row"><span>Janelas de edição (60%)</span><input type="checkbox" id="hpWin" ${prefs.showRemoteWindows ? "checked" : ""}></label>

          <div class="section-micro" style="margin-top:4px;margin-bottom:0;"><span>MEMBROS NA SALA (${peersArr.length}) — CLIQUE P/ IR ATÉ</span></div>
          ${peersArr.length ? peersArr.map(([pid, p]) => `
            <div class="hub-row">
              <button type="button" data-hjump="${esc(pid)}" style="background:none;border:none;padding:0;color:var(--text);cursor:pointer;display:flex;align-items:center;gap:6px;font-size:12.5px;text-align:left;flex:1;" title="Ir até onde ${esc(p.user?.name || "Colab")} está olhando">
                <span style="width:9px;height:9px;border-radius:50%;background:${p.user?.color || "#ff2a85"};display:inline-block;flex-shrink:0;"></span>
                <span style="text-decoration:underline;text-underline-offset:2px;">${esc(p.user?.name || "Colab")}</span>
                <span style="font-size:10px;color:var(--muted);">↗</span>
              </button>
              <input type="checkbox" data-hpeer="${esc(pid)}" ${!this.isPeerMuted(pid) ? "checked" : ""} title="Mostrar/ocultar este membro">
            </div>
          `).join("") : `<div style="font-size:11.5px;color:var(--muted);">Nenhum outro membro conectado.</div>`}
        </div>

        <div class="hub-cluster">
          <div class="hub-satellites">
            ${minimizedWins.map(([pid, rw]) => `
              <button class="sat-orb" data-rexpand="${esc(pid)}" style="background:${rw.user?.color || "#a855f7"};" title="Expandir edição de ${esc(rw.user?.name || "Colab")}: ${esc(rw.title || "Tarefa")}">
                ${esc((rw.user?.name || "C").slice(0, 2).toUpperCase())}
              </button>
            `).join("")}
          </div>
          <button class="hub-main-orb" id="hubMainOrb" title="Arraste para mover • Clique para abrir controles Multiplayer">⚡</button>
        </div>
      </div>
    `;

    const dock = this.hubRoot.querySelector("#collabHubDock");
    const orb = this.hubRoot.querySelector("#hubMainOrb");
    let moved = false;
    orb.onmousedown = (e) => {
      moved = false;
      const startX = e.clientX, startY = e.clientY;
      const rect = dock.getBoundingClientRect();
      const offX = e.clientX - rect.left, offY = e.clientY - rect.top;
      const onMove = (ev) => {
        if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 5) moved = true;
        if (!moved) return;
        this.hubPos.left = Math.max(8, Math.min(window.innerWidth - 70, ev.clientX - offX));
        this.hubPos.top = Math.max(8, Math.min(window.innerHeight - 70, ev.clientY - offY));
        dock.style.right = "auto"; dock.style.bottom = "auto";
        dock.style.left = `${this.hubPos.left}px`;
        dock.style.top = `${this.hubPos.top}px`;
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        if (!moved) { this.hubMenuOpen = !this.hubMenuOpen; this.renderHub(); }
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    };

    this.hubRoot.querySelectorAll("[data-hjump]").forEach(btn => {
      btn.onclick = () => this.jumpToPeer(btn.dataset.hjump);
    });

    this.hubRoot.querySelectorAll("[data-rexpand]").forEach(btn => {
      btn.onclick = () => {
        const rw = this.remoteWindows.get(btn.dataset.rexpand);
        if (rw) { rw.minimized = false; this.renderRemoteWindows(); this.renderHub(); }
      };
    });

    const bindPref = (id, key) => {
      const el = this.hubRoot.querySelector(id);
      if (!el) return;
      el.onchange = () => {
        prefs[key] = el.checked;
        store.save(false, true);
        this.renderHighlights();
        this.renderCursors();
        this.renderRemoteWindows();
      };
    };
    bindPref("#hpHl", "showHighlights");
    bindPref("#hpTxt", "showTextSelection");
    bindPref("#hpCur", "showCursors");
    bindPref("#hpWin", "showRemoteWindows");

    this.hubRoot.querySelectorAll("[data-hpeer]").forEach(chk => {
      chk.onchange = () => {
        prefs.mutedPeers = prefs.mutedPeers || {};
        if (chk.checked) delete prefs.mutedPeers[chk.dataset.hpeer];
        else prefs.mutedPeers[chk.dataset.hpeer] = true;
        store.save(false, true);
        this.renderHighlights();
        this.renderCursors();
        this.renderRemoteWindows();
        this.renderHub();
      };
    });
  }
}

export const collab = new CollabEngine();
