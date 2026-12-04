import { store } from "../store.js";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
function fmtBRL(v) {
  return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function renderOverview(root, ui) {
  const proj = store.getActiveProject();
  const tasks = proj.tasks || [];
  const totalTasks = tasks.length;
  const doneTasks = tasks.filter(t => t.done || t.status === "done").length;
  const criticalPending = tasks.filter(t => t.priority === "Crítica" && !t.done);
  const taskPct = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 100;

  // Finance metrics
  const ledger = proj.finance?.ledger || [];
  let rev = 0, exp = 0;
  ledger.forEach(x => {
    if (!x.valid) return;
    const part = x.amount * (x.splitEvent ?? 1);
    if (x.amount > 0) rev += part;
    else exp += part;
  });
  const net = rev + exp;
  const lots = proj.finance?.lots || [];
  const totalTicketsSold = lots.reduce((a, l) => a + (l.sold || 0), 0);
  const totalTicketsGross = lots.reduce((a, l) => a + (l.sold || 0) * (l.price || 0), 0);

  // Event Health Score (0-100): 60% task progress + 25% positive balance + 15% no overdue criticals
  const finScore = rev > 0 ? (net >= 0 ? 25 : 12) : 15;
  const critPenalty = Math.min(15, criticalPending.length * 2);
  const health = Math.max(5, Math.min(100, Math.round(taskPct * 0.6 + finScore + (15 - critPenalty))));
  const healthColor = health >= 75 ? "#00f0b5" : (health >= 45 ? "#f59e0b" : "#fb7185");
  const circ = 2 * Math.PI * 52;
  const offset = circ - (health / 100) * circ;

  // Urgent tasks (Crítica / Alta not done, top 6)
  const prioRank = { "Crítica": 0, "Alta": 1, "Média": 2, "Baixa": 3 };
  const urgentTasks = tasks
    .filter(t => !t.done && t.status !== "done")
    .sort((a, b) => (prioRank[a.priority] ?? 9) - (prioRank[b.priority] ?? 9))
    .slice(0, 6);

  // Upcoming calendar events
  const today = new Date().toISOString().slice(0, 10);
  const upcomingCal = [...(proj.calendar || [])]
    .sort((a, b) => (a.date || "").localeCompare(b.date || ""))
    .filter(e => !e.date || e.date >= today)
    .slice(0, 5);

  const maxLotGross = Math.max(1, ...lots.map(l => (l.sold || 0) * (l.price || 0)));

  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Saúde do Evento</div><div class="kpi-val" style="color:${healthColor}">${health}%</div><div class="kpi-sub">${doneTasks}/${totalTasks} tarefas concluídas</div></div>
      <div class="kpi"><div class="kpi-label">Saldo Líquido</div><div class="kpi-val ${net >= 0 ? "c-pos" : "c-neg"}">${fmtBRL(net)}</div><div class="kpi-sub">Entradas: ${fmtBRL(rev)}</div></div>
      <div class="kpi"><div class="kpi-label">Ingressos Vendidos</div><div class="kpi-val c-purple">${totalTicketsSold}</div><div class="kpi-sub">Bruto lotes: ${fmtBRL(totalTicketsGross)}</div></div>
      <div class="kpi"><div class="kpi-label">Críticas Pendentes</div><div class="kpi-val c-danger">${criticalPending.length}</div><div class="kpi-sub">Data alvo: ${esc(proj.date)}</div></div>
    </div>

    <div class="grid-2">
      <!-- Saúde do Evento -->
      <div class="card">
        <h3>💓 Saúde & Progresso do Evento</h3>
        <div class="health-wrap">
          <div class="health-ring">
            <svg viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="10"/>
              <circle cx="60" cy="60" r="52" fill="none" stroke="${healthColor}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/>
            </svg>
            <div class="health-center">
              <strong style="font-size:24px;color:${healthColor}">${health}%</strong>
              <span style="font-size:10px;color:var(--muted);">SAÚDE</span>
            </div>
          </div>
          <div style="flex:1;min-width:200px;">
            <div class="bar-chart-row">
              <div class="bar-chart-head"><span>Conclusão de Tarefas</span><strong class="mono">${taskPct}%</strong></div>
              <div class="bar-chart-track"><div class="bar-chart-fill" style="width:${taskPct}%"></div></div>
            </div>
            <div class="bar-chart-row">
              <div class="bar-chart-head"><span>Receitas vs Custos</span><strong class="mono">${rev > 0 ? Math.min(100, Math.round((Math.abs(exp) / rev) * 100)) : 0}% comprometido</strong></div>
              <div class="bar-chart-track"><div class="bar-chart-fill" style="width:${rev > 0 ? Math.min(100, Math.round((Math.abs(exp) / rev) * 100)) : 0}%;background:linear-gradient(90deg,#38bdf8,#ff2a85);"></div></div>
            </div>
            <div style="font-size:12px;color:var(--muted);margin-top:8px;">
              CRM: <strong>${(proj.crm || []).length}</strong> contatos • Notas/Atas: <strong>${(proj.notes || []).length}</strong> • Arquivos: <strong>${(proj.files || []).length}</strong>
            </div>
          </div>
        </div>
      </div>

      <!-- Vendas por Lote -->
      <div class="card">
        <h3>🎟️ Desempenho de Vendas (Lotes)</h3>
        ${lots.length ? lots.map(l => {
          const g = (l.sold || 0) * (l.price || 0);
          const w = Math.round((g / maxLotGross) * 100);
          return `
            <div class="bar-chart-row">
              <div class="bar-chart-head">
                <span>${esc(l.title)} <span style="color:var(--muted);">(${l.sold} un.)</span></span>
                <strong class="mono c-pos">${fmtBRL(g)}</strong>
              </div>
              <div class="bar-chart-track"><div class="bar-chart-fill" style="width:${w}%"></div></div>
            </div>
          `;
        }).join("") : `<div style="color:var(--muted);font-size:13px;">Nenhum lote cadastrado no módulo Financeiro.</div>`}
      </div>
    </div>

    <div class="grid-2">
      <!-- Tarefas Mais Urgentes -->
      <div class="card">
        <h3>🔥 Tarefas Mais Urgentes <button class="btn btn-sm btn-ghost" id="ovGoTasks">Ver todas →</button></h3>
        ${urgentTasks.length ? urgentTasks.map(t => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;">
            <div style="min-width:0;">
              <strong style="font-size:13px;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(t.title)}</strong>
              <span style="font-size:11px;color:var(--muted);">${esc(t.due || "Sem prazo")} • ${(t.owners?.length ? t.owners.join(", ") : (t.owner || "Sem responsável"))}</span>
            </div>
            <span class="chip ${t.priority === "Crítica" ? "chip-danger" : "chip-warn"}">${esc(t.priority)}</span>
          </div>
        `).join("") : `<div style="color:var(--muted);">Todas as tarefas estão concluídas!</div>`}
      </div>

      <!-- Próximos Eventos / Marcos -->
      <div class="card">
        <h3>📅 Próximos Marcos do Calendário <button class="btn btn-sm btn-ghost" id="ovGoCal">Abrir Agenda →</button></h3>
        ${upcomingCal.length ? upcomingCal.map(e => `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;">
            <div>
              <strong style="font-size:13px;">${esc(e.title)}</strong>
              <div style="font-size:11px;color:var(--muted);">${esc(e.category || "Evento")}</div>
            </div>
            <span class="chip chip-cyan">${esc(e.date)} ${esc(e.time || "")}</span>
          </div>
        `).join("") : `<div style="color:var(--muted);">Nenhum marco futuro cadastrado.</div>`}
      </div>
    </div>
  `;

  root.querySelector("#ovGoTasks").onclick = () => { store.state.activeModule = "tasks"; store.save(false); };
  root.querySelector("#ovGoCal").onclick = () => { store.state.activeModule = "calendar"; store.save(false); };
}
