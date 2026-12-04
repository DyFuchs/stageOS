const { WebSocketServer } = require("ws");
const PORT = process.env.PORT || 8787;
const wss = new WebSocketServer({ port: PORT });
const rooms = new Map();

function broadcastRoom(roomId, data, sender) {
  const set = rooms.get(roomId);
  if (!set) return;
  const raw = JSON.stringify(data);
  for (const client of set) {
    if (client !== sender && client.readyState === 1) client.send(raw);
  }
}

wss.on("connection", (ws) => {
  ws._room = "sala-producao";
  ws._peerId = null;
  ws.on("message", (buf) => {
    let msg;
    try { msg = JSON.parse(buf.toString()); } catch { return; }
    if (msg.type === "join") {
      if (rooms.get(ws._room)) rooms.get(ws._room).delete(ws);
      ws._room = msg.room || "sala-producao";
      ws._peerId = msg.senderId || null;
      if (!rooms.has(ws._room)) rooms.set(ws._room, new Set());
      rooms.get(ws._room).add(ws);
      broadcastRoom(ws._room, msg, ws);
      return;
    }
    if (ws._room) broadcastRoom(ws._room, msg, ws);
  });
  ws.on("close", () => {
    const set = rooms.get(ws._room);
    if (set) {
      set.delete(ws);
      if (ws._peerId) broadcastRoom(ws._room, { type: "leave", peerId: ws._peerId }, ws);
      if (set.size === 0) rooms.delete(ws._room);
    }
  });
});

console.log(`[STAGE//OS Collab] WebSocket rodando em ws://localhost:${PORT}`);
