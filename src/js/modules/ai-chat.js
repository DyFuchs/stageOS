import { store } from "../store.js";
import { collab } from "../collab.js";

// activeAiChannel: "general" | "policy" | "<botId>"
let activeAiChannel = "general";
let generalTargetBotId = "auto"; // "auto" | "all" | "<botId>"
const thinkingBots = new Set(); // botIds currently generating
const rateTracker = new Map();  // peerId -> [timestamps]
let lastMountArgs = null;

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

export function normalizeAgentText(text) {
  return String(text ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\\n/g, "\n")
    .normalize("NFC");
}

export function renderMarkdown(raw) {
  const norm = normalizeAgentText(raw);
  const codeBlocks = [];
  let s = norm.replace(/```(\w*)\n?([\s\S]*?)```/g, (_m, _lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre><code>${esc(code.trim())}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });

  s = esc(s);
  s = s.replace(/`([^`\n]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__(.+?)__/g, "<u>$1</u>");
  s = s.replace(/~~(.+?)~~/g, "<s>$1</s>");
  s = s.replace(/(^|[^\*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" style="color:var(--neon-cyan);text-decoration:underline;">$1</a>');

  const lines = s.split("\n");
  const out = [];
  let inUl = false;
  for (const line of lines) {
    if (/^\s*[-*•]\s+/.test(line)) {
      if (!inUl) { out.push("<ul>"); inUl = true; }
      out.push(`<li>${line.replace(/^\s*[-*•]\s+/, "")}</li>`);
    } else {
      if (inUl) { out.push("</ul>"); inUl = false; }
      if (/^###\s+/.test(line)) out.push(`<div style="font-weight:700;font-size:14px;margin:6px 0 3px;">${line.replace(/^###\s+/, "")}</div>`);
      else if (/^##\s+/.test(line)) out.push(`<div style="font-weight:800;font-size:15px;margin:8px 0 4px;color:var(--neon-cyan);">${line.replace(/^##\s+/, "")}</div>`);
      else if (/^#\s+/.test(line)) out.push(`<div style="font-weight:800;font-size:16px;margin:8px 0 4px;color:var(--neon-cyan);">${line.replace(/^#\s+/, "")}</div>`);
      else if (line.trim() === "") out.push("<br>");
      else out.push(`<p>${line}</p>`);
    }
  }
  if (inUl) out.push("</ul>");

  let html = out.join("");
  codeBlocks.forEach((blk, idx) => { html = html.replace(`@@CODEBLOCK_${idx}@@`, blk); });
  return html;
}

function ensureAiChat(proj) {
  if (!proj.aiChat) proj.aiChat = { general: [], direct: {} };
  if (!Array.isArray(proj.aiChat.general)) proj.aiChat.general = [];
  if (!proj.aiChat.direct || typeof proj.aiChat.direct !== "object") proj.aiChat.direct = {};
  return proj.aiChat;
}

function getAllConnectedBots() {
  const mine = { ...collab.getMyBot(), isMine: true };
  const list = [mine];
  for (const [peerId, peer] of collab.peers.entries()) {
    const b = peer.bot || {
      id: `bot-${peerId}`,
      name: `Bot de ${peer.user?.name || "Colab"}`,
      ownerId: peerId,
      ownerName: peer.user?.name || "Colab",
      ownerColor: peer.user?.color || "#a855f7",
      model: "remoto",
      enabled: true,
      accessMode: "all",
      allowOthersInGeneral: true,
      allowOthersPrivate: true,
      allowOthersExecuteActions: false,
      autoRespondGeneral: false
    };
    list.push({ ...b, isMine: false });
  }
  return list;
}

function refreshIfActive() {
  if (store.state.activeModule === "ai" && lastMountArgs) {
    renderAiChat(lastMountArgs.root, lastMountArgs.ui, lastMountArgs.appInfo);
  }
}

export function buildProjectSummary(proj) {
  if (!proj) return { empty: true, message: "Nenhum projeto ativo." };
  const tasks = proj.tasks || [];
  const done = tasks.filter(t => t.done || t.status === "done").length;
  const critical = tasks.filter(t => t.priority === "Crítica" && !t.done).map(t => `${t.id}: ${t.title}`);
  const ledger = proj.finance?.ledger || [];
  let rev = 0, exp = 0;
  ledger.forEach(x => { if (!x.valid) return; const p = x.amount * (x.splitEvent ?? 1); if (x.amount > 0) rev += p; else exp += p; });
  return {
    project: proj.name,
    type: proj.type,
    date: proj.date,
    city: proj.city,
    tasksTotal: tasks.length,
    tasksDone: done,
    criticalPending: critical.slice(0, 8),
    finance: { revenue: rev, expenses: exp, netBalance: rev + exp },
    crmCount: (proj.crm || []).length,
    upcomingEvents: (proj.calendar || []).slice(0, 5)
  };
}

export function executeAgentAction(action, payload = {}) {
  const proj = store.getActiveProject();
  if (action === "get_state") return { ok: true, activeProjectId: store.state.activeProjectId, projects: store.state.projects };
  if (action === "get_summary") return { ok: true, summary: buildProjectSummary(proj) };
  if (!proj) return { ok: false, error: "Nenhum projeto ativo." };

  if (action === "list_tasks") {
    return { ok: true, tasks: proj.tasks.map(t => ({ id: t.id, title: t.title, priority: t.priority, status: t.status, done: t.done, owners: t.owners || [t.owner].filter(Boolean), due: t.due })) };
  }
  if (action === "create_task") {
    const title = normalizeAgentText(payload.title || "").trim();
    if (!title) return { ok: false, error: "Título obrigatório." };
    const owners = Array.isArray(payload.owners) ? payload.owners : (payload.owner ? [payload.owner] : []);
    const t = {
      id: "T" + (proj.tasks.length + 1).toString().padStart(2, "0"),
      title,
      phases: [payload.phase || "Geral"],
      phase: payload.phase || "Geral",
      group: "Agente IA",
      priority: payload.priority || "Média",
      status: "todo",
      done: false,
      owners,
      owner: owners.join(", "),
      due: payload.dueDate || "Contínuo",
      dueDate: payload.dueDate || "",
      tags: Array.isArray(payload.tags) ? payload.tags : ["IA"],
      notes: normalizeAgentText(payload.notes || ""),
      expanded: false,
      subtasks: [],
      threads: []
    };
    proj.tasks.unshift(t);
    store.save(true);
    return { ok: true, task: t };
  }
  if (action === "complete_task") {
    const t = proj.tasks.find(x => x.id === payload.id);
    if (!t) return { ok: false, error: "Tarefa não encontrada." };
    t.done = true; t.status = "done";
    store.save(true);
    return { ok: true, id: t.id };
  }
  if (action === "add_finance") {
    const desc = normalizeAgentText(payload.desc || "").trim();
    const amount = Number(payload.amount);
    if (!desc || isNaN(amount)) return { ok: false, error: "Descrição e valor obrigatórios." };
    const item = {
      id: "F" + (proj.finance.ledger.length + 1).toString().padStart(2, "0"),
      date: proj.date,
      desc,
      payer: payload.payer || "Equipe",
      ref: "Evento",
      valid: true,
      splitEvent: 1,
      splitPartner: 0,
      amount,
      tags: ["IA"]
    };
    proj.finance.ledger.unshift(item);
    store.save(true);
    return { ok: true, entry: item };
  }
  if (action === "add_note") {
    const n = {
      id: "N" + Date.now().toString(36),
      title: normalizeAgentText(payload.title || "Nota da IA"),
      category: "Ata",
      pinned: false,
      updatedAt: new Date().toISOString().slice(0, 10),
      content: normalizeAgentText(payload.content || "")
    };
    proj.notes.unshift(n);
    store.save(true);
    return { ok: true, note: n };
  }
  return { ok: false, error: `Ação desconhecida: ${action}` };
}

function checkMyBotPolicy(requesterPeerId, requesterName, channelType) {
  const pol = store.state.settings.botPolicy || {};
  const isOwner = requesterPeerId === store.session.sessionId;
  if (pol.enabled === false) return { allowed: false, reason: "Bot pausado pelo dono." };
  if (isOwner) return { allowed: true, canExecuteActions: true };

  if (pol.accessMode === "owner_only") return { allowed: false, reason: `Apenas ${store.session.name} pode falar com este bot.` };
  if (pol.blockedPeers?.[requesterPeerId]) return { allowed: false, reason: `Você foi restringido de usar o bot de ${store.session.name}.` };
  if (pol.accessMode === "whitelist" && !pol.allowedPeers?.[requesterPeerId]) {
    return { allowed: false, reason: `Este bot está em modo lista permitida (Whitelist).` };
  }
  if (channelType === "general" && pol.allowOthersInGeneral === false) {
    return { allowed: false, reason: `${store.session.name} desativou respostas para outros usuários no Chat Geral.` };
  }
  if (channelType === "direct" && pol.allowOthersPrivate === false) {
    return { allowed: false, reason: `${store.session.name} desativou chat individual (1:1) com este bot.` };
  }

  // Rate limit per minute
  const maxPm = Number(pol.maxMsgsPerMinute || 0);
  if (maxPm > 0) {
    const now = Date.now();
    const arr = (rateTracker.get(requesterPeerId) || []).filter(t => now - t < 60000);
    if (arr.length >= maxPm) {
      return { allowed: false, reason: `Limite de ${maxPm} msg/min atingido para este bot.` };
    }
    arr.push(now);
    rateTracker.set(requesterPeerId, arr);
  }

  return { allowed: true, canExecuteActions: Boolean(pol.allowOthersExecuteActions) };
}

async function runLocalFallback(text, proj, canExecuteActions) {
  const low = text.toLowerCase();
  const sum = buildProjectSummary(proj);
  const mTask = text.match(/criar tarefa[:\s]+(.+)/i);
  if (mTask) {
    if (!canExecuteActions) return "🔒 Este bot não tem permissão para executar ações para usuários externos.";
    const res = executeAgentAction("create_task", { title: mTask[1].trim(), priority: "Alta" });
    return res.ok ? `✅ Tarefa criada: **${res.task.id} — ${res.task.title}**` : `Erro: ${res.error}`;
  }
  if (low.includes("resumo") || low.includes("saúde") || low.includes("status") || low.includes("financeiro")) {
    return `📊 **Resumo de "${sum.project}"**:\n- Tarefas: **${sum.tasksDone}/${sum.tasksTotal}** concluídas\n- Críticas pendentes: **${sum.criticalPending.length}**\n- Entradas: **R$ ${sum.finance.revenue.toFixed(2)}** | Gastos: **R$ ${sum.finance.expenses.toFixed(2)}** | Saldo: **R$ ${sum.finance.netBalance.toFixed(2)}**\n- Contatos CRM: **${sum.crmCount}**`;
  }
  return `Não consegui conectar ao endpoint configurado. Comandos locais:\n- **resumo** — diagnóstico do evento\n- **criar tarefa: <título>** — adiciona tarefa`;
}

async function callMyLocalLLM({ promptText, history, requesterName, canExecuteActions }) {
  const proj = store.getActiveProject();
  const s = store.state.settings;
  const myBot = collab.getMyBot();
  const endpoint = s.aiEndpoint || "http://localhost:20128/api/v1/chat/completions";
  const model = s.aiModel || "combo1";

  let reply = "";
  let reasoning = "";

  try {
    const actionHint = canExecuteActions
      ? `Se o usuário pedir para criar uma tarefa, adicione no final um bloco:\n\`\`\`action\n{"action":"create_task","payload":{"title":"...","priority":"Alta"}}\n\`\`\``
      : `Atenção: o solicitante (${requesterName}) NÃO tem permissão para executar ações automáticas no projeto; responda apenas com texto e insights.`;

    const sysPrompt = `Você é "${myBot.name}" (agente IA de ${myBot.ownerName}) no STAGE//OS. Quem está falando com você agora é: ${requesterName}.\nContexto ao vivo do evento:\n${JSON.stringify(buildProjectSummary(proj))}\n${actionHint}\nResponda em português, usando Markdown limpo e emojis.`;

    const msgs = [
      { role: "system", content: sysPrompt },
      ...history.slice(-10).map(m => ({
        role: m.senderType === "bot" ? "assistant" : "user",
        content: m.senderType === "human" ? `[${m.authorName}]: ${m.content}` : m.content
      }))
    ];
    if (!history.length || history[history.length - 1].content !== promptText) {
      msgs.push({ role: "user", content: `[${requesterName}]: ${promptText}` });
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(s.aiApiKey ? { "Authorization": `Bearer ${s.aiApiKey}` } : {})
      },
      body: JSON.stringify({ model, messages: msgs })
    });
    const data = await res.json();
    const msgObj = data?.choices?.[0]?.message || {};
    reply = normalizeAgentText(msgObj.content || data?.error?.message || "Sem resposta do modelo.");
    reasoning = normalizeAgentText(msgObj.reasoning_content || msgObj.reasoning || "");

    const thinkMatch = reply.match(/<think>([\s\S]*?)<\/think>/i);
    if (thinkMatch) {
      reasoning = (reasoning ? reasoning + "\n" : "") + thinkMatch[1].trim();
      reply = reply.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    }

    const actMatch = reply.match(/```action\s*([\s\S]*?)```/);
    if (actMatch) {
      if (canExecuteActions) {
        try {
          const cmd = JSON.parse(actMatch[1]);
          const execRes = executeAgentAction(cmd.action, cmd.payload || {});
          if (execRes.ok) reply += `\n\n✅ Ação executada no STAGE//OS (**${cmd.action}**).`;
        } catch {}
      } else {
        reply += `\n\n🔒 Ação bloqueada pela política de permissões de ${myBot.ownerName}.`;
      }
    }
  } catch (err) {
    reply = `⚠️ Erro ao conectar em \`${endpoint}\` (${err.message}).\n\n` + await runLocalFallback(promptText, proj, canExecuteActions);
  }
  return { reply, reasoning };
}

function appendGeneralMsg(proj, msg, broadcast = false) {
  const ai = ensureAiChat(proj);
  if (ai.general.some(x => x.id === msg.id)) return;
  ai.general.push(msg);
  if (ai.general.length > 150) ai.general.shift();
  store.save(false, true);
  if (broadcast) collab.send({ type: "ai-general-msg", message: msg });
  refreshIfActive();
}

function appendDirectMsg(proj, botId, msg) {
  const ai = ensureAiChat(proj);
  if (!Array.isArray(ai.direct[botId])) ai.direct[botId] = [];
  if (ai.direct[botId].some(x => x.id === msg.id)) return;
  ai.direct[botId].push(msg);
  if (ai.direct[botId].length > 120) ai.direct[botId].shift();
  store.save(false, true);
  refreshIfActive();
}

async function runMyBotReply({ channelType, requesterPeerId, requesterName, promptText, replyToPeerId = null }) {
  const proj = store.getActiveProject();
  if (!proj) return;
  const myBot = collab.getMyBot();
  const check = checkMyBotPolicy(requesterPeerId, requesterName, channelType);

  if (!check.allowed) {
    const deniedMsg = {
      id: "AIM-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      senderType: "system",
      authorId: myBot.id,
      authorName: myBot.name,
      ownerName: myBot.ownerName,
      color: "#f59e0b",
      content: `🔒 **${myBot.name}**: ${check.reason}`,
      ts: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    };
    if (channelType === "general") {
      appendGeneralMsg(proj, deniedMsg, true);
    } else if (replyToPeerId && replyToPeerId !== store.session.sessionId) {
      collab.send({ type: "ai-direct-res", targetPeerId: replyToPeerId, botId: myBot.id, message: deniedMsg });
    } else {
      appendDirectMsg(proj, myBot.id, deniedMsg);
    }
    return;
  }

  thinkingBots.add(myBot.id);
  collab.send({ type: "ai-bot-typing", botId: myBot.id, botName: myBot.name, active: true });
  refreshIfActive();

  const ai = ensureAiChat(proj);
  const history = channelType === "general" ? ai.general : (ai.direct[myBot.id] || []);
  const { reply, reasoning } = await callMyLocalLLM({
    promptText,
    history,
    requesterName,
    canExecuteActions: check.canExecuteActions
  });

  thinkingBots.delete(myBot.id);
  collab.send({ type: "ai-bot-typing", botId: myBot.id, botName: myBot.name, active: false });

  const botMsg = {
    id: "AIM-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    senderType: "bot",
    authorId: myBot.id,
    authorName: myBot.name,
    ownerId: myBot.ownerId,
    ownerName: myBot.ownerName,
    color: myBot.ownerColor,
    content: reply,
    reasoning,
    ts: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
  };

  if (channelType === "general") {
    appendGeneralMsg(proj, botMsg, true);
  } else {
    appendDirectMsg(proj, myBot.id, botMsg);
    if (replyToPeerId && replyToPeerId !== store.session.sessionId) {
      collab.send({ type: "ai-direct-res", targetPeerId: replyToPeerId, botId: myBot.id, message: botMsg });
    }
  }
  refreshIfActive();
}

export function handleIncomingAiEvent(msg) {
  const proj = store.getActiveProject();
  if (!proj || !msg) return;
  const myBot = collab.getMyBot();

  if (msg.type === "bot-announce") {
    refreshIfActive();
  } else if (msg.type === "ai-bot-typing") {
    if (msg.active) thinkingBots.add(msg.botId);
    else thinkingBots.delete(msg.botId);
    refreshIfActive();
  } else if (msg.type === "ai-general-msg" && msg.message) {
    appendGeneralMsg(proj, msg.message, false);
    // Check if our bot should respond to this general message
    if (msg.message.senderType === "human") {
      const targetBotId = msg.targetBotId || "auto";
      const txtLower = (msg.message.content || "").toLowerCase();
      const mentionedMe = txtLower.includes(`@${myBot.name.toLowerCase()}`) || txtLower.includes(`@${myBot.ownerName.toLowerCase()}`);
      const shouldReply =
        targetBotId === myBot.id ||
        targetBotId === "all" ||
        mentionedMe ||
        (targetBotId === "auto" && myBot.autoRespondGeneral);
      if (shouldReply) {
        runMyBotReply({
          channelType: "general",
          requesterPeerId: msg.senderId,
          requesterName: msg.message.authorName,
          promptText: msg.message.content
        });
      }
    }
  } else if (msg.type === "ai-direct-req" && msg.targetBotId === myBot.id) {
    // Another human sent a direct 1:1 message to MY bot
    const userMsg = msg.message;
    if (userMsg) appendDirectMsg(proj, myBot.id, userMsg);
    runMyBotReply({
      channelType: "direct",
      requesterPeerId: msg.senderId,
      requesterName: userMsg?.authorName || "Colab",
      promptText: userMsg?.content || "",
      replyToPeerId: msg.senderId
    });
  } else if (msg.type === "ai-direct-res" && msg.targetPeerId === store.session.sessionId && msg.message) {
    appendDirectMsg(proj, msg.botId, msg.message);
  } else if (msg.type === "ai-bulk-delete" && msg.deletedIds && Array.isArray(msg.deletedIds)) {
    // Handle bulk deletion from another peer
    const deletedSet = new Set(msg.deletedIds);
    if (msg.channel === "general") {
      ai.general = ai.general.filter(m => !deletedSet.has(m.id));
    } else if (msg.channel === "direct" && msg.botId) {
      if (ai.direct[msg.botId]) {
        ai.direct[msg.botId] = ai.direct[msg.botId].filter(m => !deletedSet.has(m.id));
      }
    }
    store.save(false, true);
    refreshIfActive();
  } else if (msg.type === "team-bulk-delete" && msg.deletedIds && Array.isArray(msg.deletedIds)) {
    // Handle bulk deletion from Team Chat
    const deletedSet = new Set(msg.deletedIds);
    const proj = store.getActiveProject();
    if (proj && proj.team && proj.team.chats) {
      const chat = proj.team.chats.find(c => c.id === msg.chatId);
      if (chat && chat.messages) {
        chat.messages = chat.messages.filter(m => !deletedSet.has(m.id));
        store.save(false, true);
        refreshIfActive();
      }
    }
  }
}

export function renderAiChat(root, ui, appInfo) {
  lastMountArgs = { root, ui, appInfo };
  const proj = store.getActiveProject();
  if (!proj) return;
  const ai = ensureAiChat(proj);
  const s = store.state.settings;
  if (!s.aiEndpoint) s.aiEndpoint = "http://localhost:20128/api/v1/chat/completions";
  if (!s.aiModel) s.aiModel = "combo1";
  if (s.aiShowReasoning === undefined) s.aiShowReasoning = true;
  if (!s.botPolicy) s.botPolicy = {};
  const pol = s.botPolicy;

  const bots = getAllConnectedBots();
  const myBot = bots[0];
  const isPolicyTab = activeAiChannel === "policy";
  const isGeneral = activeAiChannel === "general";
  const activeBot = !isPolicyTab && !isGeneral ? bots.find(b => b.id === activeAiChannel) : null;
  if (!isPolicyTab && !isGeneral && !activeBot) activeAiChannel = "general";

  const activeMsgs = isGeneral
    ? ai.general
    : (activeBot ? (ai.direct[activeBot.id] || []) : []);

  // Phase 3: Multi-select state
  if (!window.aiChatMultiSelect) window.aiChatMultiSelect = { selectedMsgIds: new Set(), mode: false };
  const multiSelect = window.aiChatMultiSelect;

  const anyThinking = isGeneral
    ? thinkingBots.size > 0
    : (activeBot ? thinkingBots.has(activeBot.id) : false);

  root.innerHTML = `
    <div class="ai-hub-layout">
      <!-- Sidebar: Chat Geral + Abas Individuais de cada Agente Conectado + Gerenciar Meu Bot -->
      <div class="card ai-sidebar">
        <div class="section-micro"><span>SALA DE IA MULTI-AGENTE</span></div>
        <button class="ai-agent-tab ${activeAiChannel === "general" ? "active" : ""}" data-aichan="general">
          <div>
            <div style="font-weight:700;font-size:13px;">🌐 Chat Geral (Todos)</div>
            <div style="font-size:10.5px;color:var(--muted);">Humanos + ${bots.length} agente(s)</div>
          </div>
          <span class="nav-pill">${ai.general.length}</span>
        </button>

        <div class="section-micro" style="margin-top:8px;"><span>AGENTES CONECTADOS (${bots.length})</span></div>
        ${bots.map(b => {
          const locked = !b.isMine && (!b.enabled || b.accessMode === "owner_only" || !b.allowOthersPrivate);
          const count = (ai.direct[b.id] || []).length;
          return `
            <button class="ai-agent-tab ${activeAiChannel === b.id ? "active" : ""}" data-aichan="${esc(b.id)}">
              <div style="min-width:0;">
                <div style="font-weight:600;font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${b.enabled ? b.ownerColor : "var(--muted)"};margin-right:5px;"></span>
                  🤖 ${esc(b.name)}
                </div>
                <div style="font-size:10.5px;color:var(--muted);">
                  ${b.isMine ? "Seu agente" : `Dono: ${esc(b.ownerName)}`} • ${esc(b.model)} ${locked ? "🔒" : ""}
                </div>
              </div>
              <span class="nav-pill">${thinkingBots.has(b.id) ? "…" : count}</span>
            </button>
          `;
        }).join("")}

        <div style="margin-top:auto;padding-top:8px;border-top:1px solid var(--border);">
          <button class="ai-agent-tab ${activeAiChannel === "policy" ? "active" : ""}" data-aichan="policy">
            <div>
              <div style="font-weight:700;font-size:12.5px;">🛡️ Gerenciar Meu Bot</div>
              <div style="font-size:10.5px;color:var(--muted);">Permissões, API & restrições</div>
            </div>
          </button>
        </div>
      </div>

      <!-- Main Panel -->
      <div class="card ai-chat-card" id="aiMainPanel">
        ${isPolicyTab ? renderPolicyHtml(s, pol, myBot, appInfo) : `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding-bottom:8px;border-bottom:1px solid var(--border);margin-bottom:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:15px;">
                ${isGeneral ? "🌐 Chat Geral — Humanos & Todos os Agentes" : `🤖 Chat Individual: ${esc(activeBot.name)}`}
              </strong>
              <div style="font-size:11px;color:var(--muted);">
                ${isGeneral
                  ? `Todas as conversas da sala aparecem aqui. Use @NomeDoBot ou selecione abaixo para acionar qualquer agente.`
                  : `Dono: ${esc(activeBot.ownerName)} • Modelo: ${esc(activeBot.model)} • Ações: ${activeBot.isMine || activeBot.allowOthersExecuteActions ? "Permitidas" : "Somente leitura"}`}
              </div>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${!multiSelect.mode ? `
                <button class="btn btn-sm" id="aiMultiSelectBtn" title="Selecionar múltiplas mensagens">☑ Selecionar</button>
              ` : ""}
              <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;cursor:pointer;">
                <input type="checkbox" id="chkShowReason" ${s.aiShowReasoning ? "checked" : ""}> Mostrar raciocínio
              </label>
            </div>
          </div>

          <div class="ai-messages" id="aiMsgs">
            ${activeMsgs.length ? activeMsgs.map(m => {
              const isMineHuman = m.senderType === "human" && m.authorId === store.session.sessionId;
              const cls = m.senderType === "system" ? "system-notice"
                : isMineHuman ? "user"
                : m.senderType === "bot" ? (m.ownerId === store.session.sessionId ? "assistant" : "bot-remote")
                : "assistant";
              const isSelected = multiSelect.selectedMsgIds.has(m.id);
              return `
                <div class="ai-msg ${cls} ${isSelected ? "selected" : ""}" data-msg-id="${esc(m.id)}">
                  ${multiSelect.mode ? `<input type="checkbox" class="msg-select-checkbox" data-msg-id="${esc(m.id)}" ${isSelected ? "checked" : ""}>` : ""}
                  ${m.senderType !== "system" ? `
                    <div class="ai-msg-meta">
                      <strong style="color:${m.color || "var(--neon-cyan)"};">
                        ${m.senderType === "bot" ? "🤖" : "👤"} ${esc(m.authorName)}
                        ${m.senderType === "bot" && m.ownerName ? `<span style="font-weight:400;color:var(--muted);">(de ${esc(m.ownerName)})</span>` : ""}
                      </strong>
                      <span class="mono" style="color:var(--muted);font-size:10.5px;">${esc(m.ts || "")}</span>
                    </div>
                  ` : ""}
                  ${m.reasoning && s.aiShowReasoning ? `
                    <details class="ai-reasoning">
                      <summary>🧠 Raciocínio do modelo</summary>
                      <div style="margin-top:6px;white-space:pre-wrap;">${esc(m.reasoning)}</div>
                    </details>
                  ` : ""}
                  <div>${renderMarkdown(m.content)}</div>
                </div>
              `;
            }).join("") : `
              <div style="margin:auto;text-align:center;color:var(--muted);max-width:420px;font-size:13px;">
                ${isGeneral
                  ? "Nenhuma mensagem no Chat Geral ainda. Converse com a equipe ou acione qualquer agente de IA conectado!"
                  : `Inicie uma conversa individual com **${esc(activeBot.name)}**.`}
              </div>
            `}
          </div>

          ${multiSelect.mode ? `
            <div class="bulk-actions-bar" id="aiBulkActions">
              <span class="bulk-count">${multiSelect.selectedIds.size} selecionada(s)</span>
              <button class="btn btn-danger btn-sm" id="aiBulkDelete">🗑 Excluir Selecionadas</button>
              <button class="btn btn-ghost btn-sm" id="aiCancelMulti">Cancelar</button>
            </div>
          ` : ""}

          <div class="ai-loading-bar ${anyThinking ? "active" : ""}">
            <div class="ai-loading-fill"></div>
          </div>
          ${anyThinking ? `<div style="font-size:11px;color:var(--neon-cyan);font-family:var(--font-mono);margin-bottom:6px;">✦ Agente IA pensando...</div>` : ""}

          ${isGeneral ? `
            <div class="ai-target-strip">
              <span style="color:var(--muted);">Responder com:</span>
              <button type="button" class="micro-btn ${generalTargetBotId === "auto" ? "btn-neon" : ""}" data-gtgt="auto">Auto (@menção)</button>
              <button type="button" class="micro-btn ${generalTargetBotId === "all" ? "btn-neon" : ""}" data-gtgt="all">Todos os Bots</button>
              ${bots.map(b => `<button type="button" class="micro-btn ${generalTargetBotId === b.id ? "btn-neon" : ""}" data-gtgt="${esc(b.id)}">🤖 ${esc(b.name)}</button>`).join("")}
            </div>
          ` : ""}

          <div class="ai-composer">
            <textarea id="aiPrompt" data-mentions="1" placeholder="${isGeneral ? "Escreva no Chat Geral (Enter envia, Shift+Enter quebra linha)..." : `Pergunte para ${esc(activeBot.name)}...`}" data-collab-id="ai-chat-input"></textarea>
            <button class="btn btn-neon" id="aiSend" style="height:54px;">Enviar ↗</button>
          </div>
        `}
      </div>
    </div>
  `;

  // Sidebar channel switching
  root.querySelectorAll("[data-aichan]").forEach(btn => {
    btn.onclick = () => { activeAiChannel = btn.dataset.aichan; renderAiChat(root, ui, appInfo); };
  });

  if (isPolicyTab) {
    bindPolicyEvents(root, ui, s, pol, appInfo);
    return;
  }

  const msgsEl = root.querySelector("#aiMsgs");
  if (msgsEl) msgsEl.scrollTop = msgsEl.scrollHeight;

  root.querySelector("#chkShowReason").onchange = (e) => {
    s.aiShowReasoning = e.target.checked;
    store.save(false, true);
    renderAiChat(root, ui, appInfo);
  };

  root.querySelectorAll("[data-gtgt]").forEach(btn => {
    btn.onclick = () => { generalTargetBotId = btn.dataset.gtgt; renderAiChat(root, ui, appInfo); };
  });

  // Phase 3: Multi-select handlers
  const multiSelectBtn = root.querySelector("#aiMultiSelectBtn");
  if (multiSelectBtn) {
    multiSelectBtn.onclick = () => {
      multiSelect.mode = true;
      renderAiChat(root, ui, appInfo);
    };
  }

  const bulkDeleteBtn = root.querySelector("#aiBulkDelete");
  const cancelMultiBtn = root.querySelector("#aiCancelMulti");
  if (bulkDeleteBtn) {
    bulkDeleteBtn.onclick = () => bulkDeleteMessages(root, ui, proj, isGeneral, activeBot);
  }
  if (cancelMultiBtn) {
    cancelMultiBtn.onclick = () => {
      multiSelect.mode = false;
      multiSelect.selectedMsgIds.clear();
      renderAiChat(root, ui, appInfo);
    };
  }

  // Click on message to toggle selection (only in multi-select mode)
  root.querySelectorAll(".ai-msg[data-msg-id]").forEach(el => {
    el.onclick = (e) => {
      if (multiSelect.mode && !e.target.closest(".msg-select-checkbox")) {
        const msgId = el.dataset.msgId;
        if (multiSelect.selectedMsgIds.has(msgId)) multiSelect.selectedMsgIds.delete(msgId);
        else multiSelect.selectedMsgIds.add(msgId);
        renderAiChat(root, ui, appInfo);
      }
    };
  });

  // Checkbox changes
  root.querySelectorAll(".msg-select-checkbox").forEach(chk => {
    chk.onchange = (e) => {
      e.stopPropagation();
      const msgId = chk.dataset.msgId;
      if (chk.checked) multiSelect.selectedMsgIds.add(msgId);
      else multiSelect.selectedMsgIds.delete(msgId);
      renderAiChat(root, ui, appInfo);
    };
  });

  const sendMsg = () => {
    const inp = root.querySelector("#aiPrompt");
    const text = inp.value.trim();
    if (!text) return;
    inp.value = "";

    const humanMsg = {
      id: "AIM-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
      senderType: "human",
      authorId: store.session.sessionId,
      authorName: store.session.name,
      color: store.session.color,
      content: text,
      ts: new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
    };

    if (isGeneral) {
      appendGeneralMsg(proj, humanMsg, false);
      collab.send({ type: "ai-general-msg", message: humanMsg, targetBotId: generalTargetBotId });

      // Check if MY own bot should respond locally
      const txtLow = text.toLowerCase();
      const mentionedMine = txtLow.includes(`@${myBot.name.toLowerCase()}`);
      const shouldMyBotRun =
        generalTargetBotId === myBot.id ||
        generalTargetBotId === "all" ||
        mentionedMine ||
        (generalTargetBotId === "auto" && (myBot.autoRespondGeneral || !collab.connectedWs));

      if (shouldMyBotRun) {
        runMyBotReply({
          channelType: "general",
          requesterPeerId: store.session.sessionId,
          requesterName: store.session.name,
          promptText: text
        });
      }
    } else if (activeBot) {
      appendDirectMsg(proj, activeBot.id, humanMsg);
      if (activeBot.isMine) {
        runMyBotReply({
          channelType: "direct",
          requesterPeerId: store.session.sessionId,
          requesterName: store.session.name,
          promptText: text
        });
      } else {
        // Invoke remote peer's bot over WebSocket
        collab.send({ type: "ai-direct-req", targetBotId: activeBot.id, message: humanMsg });
      }
    }
  };

  root.querySelector("#aiSend").onclick = sendMsg;
  root.querySelector("#aiPrompt").onkeydown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendMsg(); }
  };
}

function renderPolicyHtml(s, pol, myBot, appInfo) {
  const peers = Array.from(collab.peers.entries());
  return `
    <div style="overflow-y:auto;display:flex;flex-direction:column;gap:12px;">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;">🛡️ Gerenciar Meu Bot & Restrições de Usuários</h3>
        <button class="btn btn-sm btn-neon" id="polSaveBtn">Salvar & Sincronizar Bot</button>
      </div>

      <div class="grid-2">
        <div class="field"><label>Nome do Meu Bot na Sala</label><input type="text" id="polBotName" value="${esc(pol.botName || "")}" placeholder="Ex: Bot de ${esc(store.session.name)} / Hermes"></div>
        <div class="field"><label>Modelo LLM</label><input type="text" id="polModel" value="${esc(s.aiModel || "combo1")}"></div>
      </div>
      <div class="grid-2">
        <div class="field"><label>Endpoint LLM</label><input type="text" id="polEndpoint" value="${esc(s.aiEndpoint || "http://localhost:20128/api/v1/chat/completions")}"></div>
        <div class="field"><label>API Key (opcional p/ local)</label><input type="password" id="polKey" value="${esc(s.aiApiKey || "")}" placeholder="Opcional"></div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Modo de Acesso ao Meu Bot</label>
          <select id="polAccessMode">
            <option value="all" ${(pol.accessMode || "all") === "all" ? "selected" : ""}>Todos na sala (exceto bloqueados)</option>
            <option value="whitelist" ${pol.accessMode === "whitelist" ? "selected" : ""}>Somente lista permitida (Whitelist)</option>
            <option value="owner_only" ${pol.accessMode === "owner_only" ? "selected" : ""}>Somente eu (Privado)</option>
          </select>
        </div>
        <div class="field">
          <label>Limite p/ outros usuários (msg/min, 0 = sem limite)</label>
          <input type="number" id="polRate" min="0" max="120" value="${Number(pol.maxMsgsPerMinute ?? 10)}">
        </div>
      </div>

      <div class="grid-2">
        <label class="hub-row"><span>Bot ativo na sala</span><input type="checkbox" id="polEnabled" ${pol.enabled !== false ? "checked" : ""}></label>
        <label class="hub-row"><span>Permitir outros no Chat Geral</span><input type="checkbox" id="polAllowGen" ${pol.allowOthersInGeneral !== false ? "checked" : ""}></label>
        <label class="hub-row"><span>Permitir chat individual (1:1) p/ outros</span><input type="checkbox" id="polAllowPriv" ${pol.allowOthersPrivate !== false ? "checked" : ""}></label>
        <label class="hub-row"><span>Permitir outros executarem ações (tarefas/fin)</span><input type="checkbox" id="polAllowAct" ${pol.allowOthersExecuteActions ? "checked" : ""}></label>
        <label class="hub-row"><span>Responder automaticamente no Chat Geral</span><input type="checkbox" id="polAutoGen" ${pol.autoRespondGeneral ? "checked" : ""}></label>
      </div>

      <div class="section-micro" style="margin-top:4px;"><span>CONTROLE POR USUÁRIO CONECTADO NA SALA (${peers.length})</span></div>
      ${peers.length ? peers.map(([pid, p]) => {
        const isBlocked = Boolean(pol.blockedPeers?.[pid]);
        const isAllowed = Boolean(pol.allowedPeers?.[pid]);
        return `
          <div class="hub-row" style="padding:8px 10px;">
            <span style="display:flex;align-items:center;gap:7px;">
              <span style="width:10px;height:10px;border-radius:50%;background:${p.user?.color || "#ff2a85"};display:inline-block;"></span>
              <strong>${esc(p.user?.name || "Colab")}</strong>
            </span>
            <div style="display:flex;gap:8px;align-items:center;">
              ${pol.accessMode === "whitelist" ? `<label style="font-size:11.5px;display:flex;align-items:center;gap:4px;"><input type="checkbox" data-pol-wl="${esc(pid)}" ${isAllowed ? "checked" : ""}> Whitelist</label>` : ""}
              <label style="font-size:11.5px;display:flex;align-items:center;gap:4px;color:${isBlocked ? "var(--danger)" : "var(--muted)"};">
                <input type="checkbox" data-pol-blk="${esc(pid)}" ${isBlocked ? "checked" : ""}> Bloquear
              </label>
            </div>
          </div>
        `;
      }).join("") : `<div style="font-size:12px;color:var(--muted);">Nenhum outro usuário conectado no momento.</div>`}

      <div class="info-banner" style="font-size:11.5px;">
        🤖 <strong>CLI & MCP (Hermes Agent):</strong> API Local <span class="mono">${esc(appInfo.agentApiUrl || "http://127.0.0.1:4789")}</span> • CLI: <span class="mono">node cli/stageos-cli.js summary</span> • MCP: <span class="mono">node mcp/stageos-mcp.js</span>
      </div>
    </div>
  `;
}

function bindPolicyEvents(root, ui, s, pol, appInfo) {
  root.querySelector("#polSaveBtn").onclick = () => {
    pol.botName = root.querySelector("#polBotName").value.trim();
    s.aiModel = root.querySelector("#polModel").value.trim() || "combo1";
    s.aiEndpoint = root.querySelector("#polEndpoint").value.trim() || "http://localhost:20128/api/v1/chat/completions";
    s.aiApiKey = root.querySelector("#polKey").value.trim();
    pol.accessMode = root.querySelector("#polAccessMode").value;
    pol.maxMsgsPerMinute = Math.max(0, Number(root.querySelector("#polRate").value || 0));
    pol.enabled = root.querySelector("#polEnabled").checked;
    pol.allowOthersInGeneral = root.querySelector("#polAllowGen").checked;
    pol.allowOthersPrivate = root.querySelector("#polAllowPriv").checked;
    pol.allowOthersExecuteActions = root.querySelector("#polAllowAct").checked;
    pol.autoRespondGeneral = root.querySelector("#polAutoGen").checked;

    store.save(false, true);
    collab.broadcastBotInfo();
    ui.toast("Configurações do seu Bot salvas e sincronizadas!");
    renderAiChat(root, ui, appInfo);
  };

  root.querySelector("#polAccessMode").onchange = (e) => {
    pol.accessMode = e.target.value;
    store.save(false, true);
    renderAiChat(root, ui, appInfo);
  };

  root.querySelectorAll("[data-pol-blk]").forEach(chk => {
    chk.onchange = () => {
      pol.blockedPeers = pol.blockedPeers || {};
      if (chk.checked) pol.blockedPeers[chk.dataset.polBlk] = true;
      else delete pol.blockedPeers[chk.dataset.polBlk];
      store.save(false, true);
      collab.broadcastBotInfo();
    };
  });
  root.querySelectorAll("[data-pol-wl]").forEach(chk => {
    chk.onchange = () => {
      pol.allowedPeers = pol.allowedPeers || {};
      if (chk.checked) pol.allowedPeers[chk.dataset.polWl] = true;
      else delete pol.allowedPeers[chk.dataset.polWl];
      store.save(false, true);
      collab.broadcastBotInfo();
    };
  });
}

// Phase 3: Bulk delete messages for AI Chat
async function bulkDeleteMessages(root, ui, proj, isGeneral, activeBot) {
  if (multiSelect.selectedMsgIds.size === 0) return;
  
  const confirmed = confirm(`Excluir ${multiSelect.selectedMsgIds.size} mensagem(ns) selecionada(s)? Esta ação não pode ser desfeita.`);
  if (!confirmed) return;

  const deletedIds = Array.from(multiSelect.selectedMsgIds);
  const ai = ensureAiChat(proj);
  
  if (isGeneral) {
    ai.general = ai.general.filter(m => !multiSelect.selectedMsgIds.has(m.id));
  } else if (activeBot) {
    if (ai.direct[activeBot.id]) {
      ai.direct[activeBot.id] = ai.direct[activeBot.id].filter(m => !multiSelect.selectedMsgIds.has(m.id));
    }
  }
  
  multiSelect.mode = false;
  multiSelect.selectedMsgIds.clear();
  store.save(true, true);
  
  // Broadcast deletion to collaborators
  if (isGeneral) {
    collab.send({ type: "ai-bulk-delete", channel: "general", deletedIds });
  } else if (activeBot) {
    collab.send({ type: "ai-bulk-delete", channel: "direct", botId: activeBot.id, deletedIds });
  }
  
  ui.toast(`${deletedIds.length} mensagem(s) excluída(s).`);
  renderAiChat(root, ui, { ...store.state.settings });
}
