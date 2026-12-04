const { contextBridge, ipcRenderer, webFrame } = require("electron");

contextBridge.exposeInMainWorld("electronAPI", {
  getInfo: () => ipcRenderer.invoke("app:getInfo"),
  startCollabHost: (opts) => ipcRenderer.invoke("collab:startHost", opts),
  stopCollabHost: () => ipcRenderer.invoke("collab:stopHost"),
  checkUpdates: () => ipcRenderer.invoke("updater:check"),
  installUpdate: () => ipcRenderer.invoke("updater:install"),
  onUpdaterStatus: (cb) => ipcRenderer.on("updater:status", (_e, data) => cb(data)),
  setWindowMode: (mode) => ipcRenderer.invoke("window:setMode", mode),
  setZoomFactor: (factor) => webFrame.setZoomFactor(Math.min(1.6, Math.max(0.7, Number(factor) || 1))),
  openNewWindow: (peerFlag = false) => ipcRenderer.invoke("app:openNewWindow", peerFlag),
  openExternal: (url) => ipcRenderer.invoke("app:openExternal", url),
  exportDB: (jsonText) => ipcRenderer.invoke("db:export", jsonText),
  importDB: () => ipcRenderer.invoke("db:import"),
  saveTxt: (payload) => ipcRenderer.invoke("file:saveTxt", payload),
  onAgentRequest: (cb) => ipcRenderer.on("agent:request", (_e, req) => cb(req)),
  sendAgentResponse: (reqId, result) => ipcRenderer.send("agent:response", { reqId, result })
});
