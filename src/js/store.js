import { DEFAULT_LAYOUT_PROFILES, createDemoPackProject } from "./templates.js";

const STORAGE_KEY = "stageos_db_v4";

const DEFAULT_KANBAN_PRESETS = [
  {
    id: "kp-default",
    name: "Padrão (5 Colunas)",
    cols: [
      { id: "backlog", label: "Backlog",       c1: "#475569", c2: "#334155" },
      { id: "todo",    label: "A Fazer",       c1: "#38bdf8", c2: "#6366f1" },
      { id: "doing",   label: "Em Andamento",  c1: "#a855f7", c2: "#ec4899" },
      { id: "review",  label: "Revisão",       c1: "#f59e0b", c2: "#f97316" },
      { id: "done",    label: "Concluído",     c1: "#00f0b5", c2: "#22c55e" }
    ]
  },
  {
    id: "kp-agile",
    name: "Produção Ágil (3 Colunas)",
    cols: [
      { id: "todo",  label: "A Fazer",      c1: "#38bdf8", c2: "#818cf8" },
      { id: "doing", label: "Executando",   c1: "#f59e0b", c2: "#ec4899" },
      { id: "done",  label: "Pronto",       c1: "#00f0b5", c2: "#10b981" }
    ]
  },
  {
    id: "kp-client",
    name: "Aprovação & Cliente",
    cols: [
      { id: "backlog", label: "Ideias",           c1: "#64748b", c2: "#475569" },
      { id: "doing",   label: "Produzindo",       c1: "#a855f7", c2: "#38bdf8" },
      { id: "review",  label: "Aprovação Cliente",c1: "#f59e0b", c2: "#ef4444" },
      { id: "done",    label: "Aprovado",         c1: "#22c55e", c2: "#00f0b5" }
    ]
  }
];
const PEER_COLORS = ["#a855f7", "#ff2a85", "#38bdf8", "#f59e0b", "#00f0b5"];

function getParams() {
  return new URLSearchParams(window.location.search);
}

function getSessionIdentity(savedUser) {
  let sid = sessionStorage.getItem("stageos_session_id");
  if (!sid) {
    sid = "sess-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
    sessionStorage.setItem("stageos_session_id", sid);
  }
  const params = getParams();
  const peerTag = params.get("peer");
  const isClean = params.get("clean") === "1";
  if (peerTag) {
    const color = PEER_COLORS[parseInt(peerTag, 10) % PEER_COLORS.length] || "#ff2a85";
    return {
      sessionId: sid,
      name: `Convidado #${peerTag}`,
      email: "",
      color,
      loggedIn: false,
      isTestPeer: true,
      isCleanWindow: isClean
    };
  }
  return {
    sessionId: sid,
    name: savedUser?.name || "Produtor(a)",
    email: savedUser?.email || "",
    color: savedUser?.color || "#00f0b5",
    loggedIn: false,
    isTestPeer: false,
    isCleanWindow: false
  };
}

function createEmptyState() {
  return {
    version: 4,
    activeProjectId: null,
    activeModule: "overview",
    onboardingDone: false,
    activeProfileId: DEFAULT_LAYOUT_PROFILES[0].id,
    user: {
      name: "Produtor(a)",
      email: "",
      color: "#00f0b5",
      loggedIn: false
    },
    settings: {
      theme: "dark",
      colorPreset: "cyber-mint",
      fontSize: 14,
      zoom: 1,
      screenMode: "windowed",
      autoUpdate: true,
      highlightTimeoutSec: 30,
      collabUrl: "ws://localhost:8787",
      collabRoom: "sala-producao",
      collabPassword: "",
      aiEndpoint: "http://localhost:20128/api/v1/chat/completions",
      aiApiKey: "",
      aiModel: "combo1",
      aiShowReasoning: true,
      botPolicy: {
        botName: "",
        enabled: true,
        accessMode: "all", // "all" | "whitelist" | "owner_only"
        allowOthersInGeneral: true,
        allowOthersPrivate: true,
        allowOthersExecuteActions: false,
        autoRespondGeneral: false,
        maxMsgsPerMinute: 10,
        blockedPeers: {},
        allowedPeers: {}
      },
      collabPrefs: {
        showHighlights: true,
        showTextSelection: true,
        showCursors: true,
        showRemoteWindows: true,
        mutedPeers: {}
      }
    },
    layoutProfiles: structuredClone(DEFAULT_LAYOUT_PROFILES),
    activeKanbanPresetId: DEFAULT_KANBAN_PRESETS[0].id,
    kanbanPresets: structuredClone(DEFAULT_KANBAN_PRESETS),
    projects: []
  };
}

class Store {
  constructor() {
    this.listeners = new Set();
    const isClean = getParams().get("clean") === "1";
    this.storage = isClean ? sessionStorage : localStorage;
    this.state = this.load();
    // Ensure new v1.5 settings exist on older DBs
    const def = createEmptyState();
    this.state.settings = { ...def.settings, ...(this.state.settings || {}) };
    this.state.settings.collabPrefs = { ...def.settings.collabPrefs, ...(this.state.settings.collabPrefs || {}) };
    this.state.settings.botPolicy = { ...def.settings.botPolicy, ...(this.state.settings.botPolicy || {}) };
    if (!Array.isArray(this.state.kanbanPresets) || !this.state.kanbanPresets.length) {
      this.state.kanbanPresets = structuredClone(DEFAULT_KANBAN_PRESETS);
      this.state.activeKanbanPresetId = DEFAULT_KANBAN_PRESETS[0].id;
    }
    this.session = getSessionIdentity(this.state.user);
  }

  load() {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.projects)) return parsed;
      }
    } catch (e) {
      console.error("Failed loading DB:", e);
    }
    return createEmptyState();
  }

  save(broadcast = true, silent = false) {
    this.storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
    for (const fn of this.listeners) fn(this.state, broadcast, silent);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getActiveProject() {
    if (!this.state.projects.length) return null;
    return this.state.projects.find(p => p.id === this.state.activeProjectId) || this.state.projects[0];
  }

  getActiveProfile() {
    return this.state.layoutProfiles.find(p => p.id === this.state.activeProfileId) || this.state.layoutProfiles[0];
  }

  loadDemoPack() {
    const demo = createDemoPackProject();
    this.state.projects = [demo];
    this.state.activeProjectId = demo.id;
    this.save(true, false);
  }

  clearProjects() {
    this.state.projects = [];
    this.state.activeProjectId = null;
    this.save(false, false);
  }

  replaceState(nextState, broadcast = false) {
    if (!nextState || !Array.isArray(nextState.projects)) return false;
    const def = createEmptyState();
    this.state = {
      ...def,
      ...nextState,
      user: this.state.user,
      settings: { ...def.settings, ...this.state.settings, ...(nextState.settings || {}) }
    };
    this.save(broadcast, false);
    return true;
  }

  resetAll() {
    this.state = createEmptyState();
    this.save(true, false);
  }
}

export const store = new Store();

// ==================== PERMISSION HELPERS (Phase 2) ====================
const ROLE_HIERARCHY = {
  owner: 4,
  admin: 3,
  moderator: 2,
  member: 1,
  guest: 0
};

function getMemberRole(project, sessionId) {
  if (!project?.team?.members) return 'guest';
  const me = project.team.members.find(m => m.id === sessionId);
  return me?.role || 'member';
}

function roleLevel(role) {
  return ROLE_HIERARCHY[role] ?? 0;
}

function canManageRoles(actorRole, targetRole) {
  return roleLevel(actorRole) > roleLevel(targetRole);
}

function canEditMessage({ authorId, actorId, actorRole, maxAgeMs = 15 * 60 * 1000, timestamp }) {
  if (actorId === authorId) {
    if (timestamp && Date.now() - new Date(timestamp).getTime() > maxAgeMs) return false;
    return true;
  }
  return roleLevel(actorRole) >= ROLE_HIERARCHY.moderator;
}

function canDeleteMessage({ authorId, actorId, actorRole }) {
  if (actorId === authorId) return true;
  return roleLevel(actorRole) >= ROLE_HIERARCHY.admin;
}

store.helpers = {
  roleLevel,
  getMemberRole,
  canManageRoles,
  canEditMessage,
  canDeleteMessage
};
