const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const http = require("http");
const { WebSocketServer } = require("ws");
const { autoUpdater } = require("electron-updater");

let windows = new Set();
let embeddedWss = null;
let embeddedPort = 8787;
let hostConfig = { room: "", password: "" };
const rooms = new Map();

// Local Agent HTTP API (for CLI, Hermes Agent, MCP, and Webhooks)
let agentServer = null;
const AGENT_PORT = 4789;
let pendingAgentReqs = new Map();
let agentReqSeq = 1;

function getPrimaryWindow() {
  for (const w of windows) {
    if (!w.isDestroyed()) return w;
  }
  return null;
}

function invokeRendererAgent(action, payload = {}) {
  return new Promise((resolve, reject) => {
    const win = getPrimaryWindow();
    if (!win) return reject(new Error("Nenhuma janela do STAGE//OS aberta."));
    const reqId = `ag-${agentReqSeq++}`;
    const timer = setTimeout(() => {
      pendingAgentReqs.delete(reqId);
      reject(new Error("Timeout aguardando resposta da interface."));
    }, 5000);
    pendingAgentReqs.set(reqId, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
    win.webContents.send("agent:request", { reqId, action, payload });
  });
}

ipcMain.on("agent:response", (_e, { reqId, result }) => {
  const cb = pendingAgentReqs.get(reqId);
  if (cb) {
    pendingAgentReqs.delete(reqId);
    cb(result);
  }
});

function startAgentHttpServer() {
  if (agentServer) return;
  agentServer = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }

    let body = "";
    req.on("data", chunk => { body += chunk; if (body.length > 2e6) req.destroy(); });
    req.on("end", async () => {
      try {
        const parsed = body ? JSON.parse(body) : {};
        const urlObj = new URL(req.url, `http://127.0.0.1:${AGENT_PORT}`);
        const route = urlObj.pathname;

        let action = null;
        if (req.method === "GET" && route === "/health") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, app: "STAGE//OS", version: app.getVersion(), port: AGENT_PORT }));
          return;
        }
        if (req.method === "GET" && route === "/state") action = "get_state";
        else if (req.method === "GET" && route === "/summary") action = "get_summary";
        else if (req.method === "POST" && route === "/action") action = parsed.action;

        if (!action) {
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Rota não encontrada. Use GET /health, GET /summary, GET /state ou POST /action." }));
          return;
        }

        const result = await invokeRendererAgent(action, parsed.payload || parsed);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
      } catch (err) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: err?.message || "Erro interno" }));
      }
    });
  });

  agentServer.listen(AGENT_PORT, "127.0.0.1", () => {
    console.log(`[STAGE//OS Agent API] http://127.0.0.1:${AGENT_PORT}`);
  });
  agentServer.on("error", (e) => console.warn("[Agent API]", e.message));
}

function getLocalIPs() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === "IPv4" && !net.internal) ips.push(net.address);
    }
  }
  return ips;
}

function broadcastRoom(roomId, data, sender) {
  const r = rooms.get(roomId);
  if (!r) return;
  const raw = JSON.stringify(data);
  for (const client of r.clients) {
    if (client !== sender && client.readyState === 1) client.send(raw);
  }
}

function startEmbeddedServer({ port = 8787, room = "sala-producao", password = "", initialState = null } = {}) {
  if (embeddedWss) stopEmbeddedServer();
  try {
    const wss = new WebSocketServer({ port, host: "0.0.0.0" });
    hostConfig = { room: room || "sala-producao", password: password || "" };
    rooms.set(hostConfig.room, {
      password: hostConfig.password,
      clients: new Set(),
      state: initialState || null
    });

    wss.on("connection", (ws) => {
      ws._room = null;
      ws._peerId = null;

      ws.on("message", (buf) => {
        let msg;
        try { msg = JSON.parse(buf.toString()); } catch { return; }

        if (msg.type === "join") {
          const targetRoom = (msg.room || "").trim();
          const givenPass = String(msg.password || "");
          const r = rooms.get(targetRoom);

          if (!r) {
            ws.send(JSON.stringify({ type: "join-error", reason: `Sala "${targetRoom}" não encontrada neste host.` }));
            return;
          }
          if (r.password && r.password !== givenPass) {
            ws.send(JSON.stringify({ type: "join-error", reason: "Senha incorreta para esta sala." }));
            return;
          }

          if (ws._room && rooms.get(ws._room)) rooms.get(ws._room).clients.delete(ws);
          ws._room = targetRoom;
          ws._peerId = msg.senderId || null;
          r.clients.add(ws);

          if (msg.isHost && msg.state && Array.isArray(msg.state.projects)) {
            r.state = msg.state;
          }

          ws.send(JSON.stringify({
            type: "join-ok",
            room: targetRoom,
            state: r.state || { projects: [], activeProjectId: null }
          }));

          broadcastRoom(targetRoom, msg, ws);
          return;
        }

        if (!ws._room) return;
        const r = rooms.get(ws._room);
        if (!r) return;

        if (msg.type === "sync-projects" && Array.isArray(msg.projects)) {
          r.state = { projects: msg.projects, activeProjectId: msg.activeProjectId || null };
        }
        broadcastRoom(ws._room, msg, ws);
      });

      ws.on("close", () => {
        if (!ws._room) return;
        const r = rooms.get(ws._room);
        if (r) {
          r.clients.delete(ws);
          if (ws._peerId) broadcastRoom(ws._room, { type: "leave", peerId: ws._peerId }, ws);
        }
      });
    });

    embeddedWss = wss;
    embeddedPort = port;
    return { ok: true, port, room: hostConfig.room, hasPassword: !!hostConfig.password, ips: getLocalIPs() };
  } catch (err) {
    return { ok: false, message: err?.message || "Não foi possível iniciar o servidor na porta." };
  }
}

function stopEmbeddedServer() {
  if (embeddedWss) {
    try { embeddedWss.close(); } catch {}
    embeddedWss = null;
    rooms.clear();
    hostConfig = { room: "", password: "" };
  }
  return { ok: true };
}

function createWindow(query = {}) {
  const isMac = process.platform === "darwin";
  const win = new BrowserWindow({
    width: query.peer ? 1140 : 1380,
    height: query.peer ? 800 : 880,
    minWidth: 760,
    minHeight: 540,
    backgroundColor: "#08090e",
    icon: path.join(__dirname, "..", "assets", process.platform === "win32" ? "icon.ico" : "icon.png"),
    titleBarStyle: isMac ? "hiddenInset" : "default",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  win.loadFile(path.join(__dirname, "..", "src", "index.html"), { query });
  windows.add(win);
  win.on("closed", () => windows.delete(win));
  return win;
}

function broadcastUpdater(channel, payload) {
  for (const w of windows) {
    if (!w.isDestroyed()) w.webContents.send(channel, payload);
  }
}

function setupAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("checking-for-update", () => broadcastUpdater("updater:status", { state: "checking", message: "Verificando atualizações no GitHub..." }));
  autoUpdater.on("update-available", (info) => broadcastUpdater("updater:status", { state: "available", version: info.version, message: `Nova versão v${info.version} encontrada. Baixando...` }));
  autoUpdater.on("update-not-available", (info) => broadcastUpdater("updater:status", { state: "up-to-date", version: info?.version || app.getVersion(), message: `Você já está na versão mais recente (v${app.getVersion()}).` }));
  autoUpdater.on("download-progress", (p) => broadcastUpdater("updater:status", { state: "downloading", percent: Math.round(p.percent || 0), message: `Baixando atualização: ${Math.round(p.percent || 0)}%` }));
  autoUpdater.on("update-downloaded", (info) => broadcastUpdater("updater:status", { state: "downloaded", version: info.version, message: `Versão v${info.version} pronta para instalar.` }));
  autoUpdater.on("error", (err) => {
    broadcastUpdater("updater:status", {
      state: "error",
      message: app.isPackaged
        ? `Erro ao verificar atualização: ${err?.message || "falha de rede"}`
        : "Modo desenvolvimento: gere o instalador (.exe/.dmg) e publique uma Release no GitHub para ativar o auto-updater."
    });
  });
}

app.setAppUserModelId("com.stageos.eventmanager");
app.whenReady().then(() => {
  setupAutoUpdater();
  startAgentHttpServer();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  stopEmbeddedServer();
  if (agentServer) { try { agentServer.close(); } catch {} agentServer = null; }
  if (process.platform !== "darwin") app.quit();
});

ipcMain.handle("app:getInfo", () => ({
  version: app.getVersion(),
  platform: process.platform,
  isPackaged: app.isPackaged,
  serverRunning: !!embeddedWss,
  serverPort: embeddedPort,
  hostRoom: hostConfig.room,
  hasPassword: !!hostConfig.password,
  agentApiUrl: `http://127.0.0.1:${AGENT_PORT}`,
  localIPs: getLocalIPs()
}));

ipcMain.handle("collab:startHost", (_e, opts) => startEmbeddedServer(opts || {}));
ipcMain.handle("collab:stopHost", () => stopEmbeddedServer());
ipcMain.handle("updater:check", async () => {
  if (!app.isPackaged) {
    const msg = "Modo desenvolvimento: configure owner/repo no package.json e gere uma build para atualizar via GitHub Releases.";
    broadcastUpdater("updater:status", { state: "dev", message: msg });
    return { ok: false, message: msg };
  }
  try {
    const res = await autoUpdater.checkForUpdates();
    return { ok: true, version: res?.updateInfo?.version || app.getVersion() };
  } catch (err) {
    return { ok: false, message: err?.message || "Erro ao consultar GitHub." };
  }
});
ipcMain.handle("updater:install", () => autoUpdater.quitAndInstall());
ipcMain.handle("window:setMode", (event, mode) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  if (mode === "fullscreen") win.setFullScreen(true);
  else if (mode === "compact") { win.setFullScreen(false); win.setSize(960, 680, true); }
  else { win.setFullScreen(false); win.setSize(1380, 880, true); }
});
ipcMain.handle("app:openNewWindow", (_e, peerFlag) => {
  createWindow(peerFlag ? { peer: String(Date.now()).slice(-4), clean: "1" } : {});
  return true;
});
ipcMain.handle("app:openExternal", async (_event, url) => {
  if (typeof url === "string" && /^https?:\/\//i.test(url)) { await shell.openExternal(url); return true; }
  return false;
});
ipcMain.handle("db:export", async (event, jsonText) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "Exportar Banco de Dados STAGE//OS",
    defaultPath: `stageos_backup_${new Date().toISOString().slice(0, 10)}.json`,
    filters: [{ name: "JSON", extensions: ["json"] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, jsonText, "utf-8");
  return { ok: true, filePath };
});
ipcMain.handle("db:import", async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePaths } = await dialog.showOpenDialog(win, {
    title: "Importar Banco de Dados STAGE//OS",
    properties: ["openFile"],
    filters: [{ name: "JSON", extensions: ["json"] }]
  });
  if (canceled || !filePaths?.length) return { ok: false };
  return { ok: true, content: fs.readFileSync(filePaths[0], "utf-8") };
});
ipcMain.handle("file:saveTxt", async (event, { filename, text }) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const { canceled, filePath } = await dialog.showSaveDialog(win, {
    title: "Exportar Anotações (.txt)",
    defaultPath: filename || `anotacoes_${new Date().toISOString().slice(0, 10)}.txt`,
    filters: [{ name: "Arquivo de Texto", extensions: ["txt"] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, text, "utf-8");
  return { ok: true, filePath };
});
