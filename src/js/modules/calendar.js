import { store } from "../store.js";

let calYear = new Date().getFullYear();
let calMonth = new Date().getMonth();

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

export function openNewCalEventModal(ui, presetDate = "", existing = null) {
  const proj = store.getActiveProject();
  const isEdit = Boolean(existing);
  ui.openModal(isEdit ? "Editar Marco do Calendário" : "Novo Marco no Calendário", `
    <div class="field"><label>Título</label><input type="text" id="mCalTitle" value="${esc(existing?.title || "")}" placeholder="Ex: Vistoria Técnica / Passagem de Som"></div>
    <div class="grid-2">
      <div class="field"><label>Data</label><input type="date" id="mCalDate" value="${esc(existing?.date || presetDate || proj.date)}"></div>
      <div class="field"><label>Horário</label><input type="text" id="mCalTime" value="${esc(existing?.time || "18:00")}"></div>
    </div>
    <div class="field"><label>Categoria</label>
      <select id="mCalCat">
        ${["Evento","Técnica","Prazo Legal","Marketing","Reunião","Logística"].map(c => `<option ${(existing?.category || "Evento") === c ? "selected" : ""}>${c}</option>`).join("")}
      </select>
    </div>
    <div class="field"><label>Observações / Detalhes</label><textarea id="mCalNotes" rows="3" placeholder="Local, responsáveis, pauta...">${esc(existing?.notes || "")}</textarea></div>
    <div style="display:flex;justify-content:space-between;gap:8px;margin-top:6px;">
      ${isEdit ? `<button class="btn btn-danger btn-sm" id="mDelCal">Excluir</button>` : `<span></span>`}
      <div style="display:flex;gap:8px;">
        <button class="btn btn-ghost" id="mCancel">Cancelar</button>
        <button class="btn btn-neon" id="mSaveCal">${isEdit ? "Salvar Alterações" : "Adicionar"}</button>
      </div>
    </div>
  `, (body) => {
    body.querySelector("#mCancel").onclick = () => ui.closeModal();
    const delBtn = body.querySelector("#mDelCal");
    if (delBtn) {
      delBtn.onclick = () => {
        proj.calendar = proj.calendar.filter(x => x.id !== existing.id);
        store.save(true);
        ui.closeModal();
        ui.toast("Marco removido.");
      };
    }
    body.querySelector("#mSaveCal").onclick = () => {
      const title = body.querySelector("#mCalTitle").value.trim();
      const date = body.querySelector("#mCalDate").value;
      if (!title || !date) return;
      const data = {
        date,
        time: body.querySelector("#mCalTime").value.trim() || "00:00",
        title,
        category: body.querySelector("#mCalCat").value,
        notes: body.querySelector("#mCalNotes").value.trim()
      };
      if (isEdit) Object.assign(existing, data);
      else proj.calendar.push({ id: "EV" + Date.now().toString(36), ...data });
      store.save(true);
      ui.closeModal();
      ui.toast(isEdit ? "Marco atualizado!" : "Marco adicionado ao calendário!");
    };
  });
}

export function renderCalendar(root, ui) {
  const proj = store.getActiveProject();
  const firstDay = new Date(calYear, calMonth, 1);
  const startDow = firstDay.getDay();
  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
  const monthLabel = firstDay.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const todayStr = new Date().toISOString().slice(0, 10);

  const evMap = new Map();
  const pushEv = (dt, ev) => { if (!evMap.has(dt)) evMap.set(dt, []); evMap.get(dt).push(ev); };
  proj.calendar.forEach(e => pushEv(e.date, { ...e, kind: "cal" }));
  proj.tasks.forEach(t => { if (t.dueDate) pushEv(t.dueDate, { id: t.id, title: t.title, time: t.due || "", kind: "task" }); });

  const cells = [];
  for (let i = 0; i < startDow; i++) cells.push(`<div></div>`);
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dayEvs = evMap.get(dt) || [];
    cells.push(`
      <div class="cal-cell ${dt === todayStr ? "today" : ""}" data-calday="${dt}" data-collab-id="cal-${dt}">
        <div class="cal-num">${d}</div>
        ${dayEvs.slice(0, 3).map(ev => `<div class="cal-ev ${ev.kind === "task" ? "task" : ""}" ${ev.kind === "cal" ? `data-caledit="${esc(ev.id)}"` : ""} title="${esc(ev.title)}">${ev.time ? esc(ev.time) + " " : ""}${esc(ev.title)}</div>`).join("")}
        ${dayEvs.length > 3 ? `<div style="font-size:10px;color:var(--muted);">+${dayEvs.length - 3} mais</div>` : ""}
      </div>
    `);
  }

  root.innerHTML = `
    <div class="card">
      <div class="toolbar" style="margin-bottom:12px;">
        <div class="toolbar-group">
          <button class="btn btn-sm" id="calPrev">←</button>
          <strong style="font-family:var(--font-display);text-transform:uppercase;font-size:15px;">${esc(monthLabel)}</strong>
          <button class="btn btn-sm" id="calNext">→</button>
          <button class="btn btn-sm btn-ghost" id="calToday">Hoje</button>
        </div>
        <span class="chip chip-cyan">Data do Evento: ${esc(proj.date)}</span>
      </div>
      <div class="cal-grid">
        ${["DOM","SEG","TER","QUA","QUI","SEX","SÁB"].map(d => `<div class="cal-dow">${d}</div>`).join("")}
        ${cells.join("")}
      </div>
    </div>
    <div class="card">
      <h3>📌 Marcos Cadastrados (${proj.calendar.length})</h3>
      ${proj.calendar.map(e => `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;" data-collab-id="calev-${esc(e.id)}">
          <div>
            <span class="chip chip-cyan">${esc(e.date)} ${esc(e.time)}</span>
            <span class="chip" style="margin-left:4px;">${esc(e.category || "Evento")}</span>
            <strong style="margin-left:8px;">${esc(e.title)}</strong>
            ${e.notes ? `<div style="font-size:12px;color:var(--muted);margin-top:3px;">${esc(e.notes)}</div>` : ""}
          </div>
          <div style="display:flex;gap:6px;">
            <button class="icon-btn" style="width:26px;height:26px;font-size:11px;" data-evedit="${esc(e.id)}" title="Editar">✎</button>
            <button class="icon-btn" style="width:26px;height:26px;font-size:11px;" data-evdel="${esc(e.id)}" title="Excluir">✕</button>
          </div>
        </div>
      `).join("") || `<div style="color:var(--muted);">Clique em qualquer dia do calendário para adicionar um marco.</div>`}
    </div>
  `;

  root.querySelector("#calPrev").onclick = () => { calMonth--; if (calMonth < 0) { calMonth = 11; calYear--; } renderCalendar(root, ui); };
  root.querySelector("#calNext").onclick = () => { calMonth++; if (calMonth > 11) { calMonth = 0; calYear++; } renderCalendar(root, ui); };
  root.querySelector("#calToday").onclick = () => { const n = new Date(); calYear = n.getFullYear(); calMonth = n.getMonth(); renderCalendar(root, ui); };
  root.querySelectorAll("[data-caledit]").forEach(el => {
    el.onclick = (e) => {
      e.stopPropagation();
      const ev = proj.calendar.find(x => x.id === el.dataset.caledit);
      if (ev) openNewCalEventModal(ui, ev.date, ev);
    };
  });
  root.querySelectorAll("[data-calday]").forEach(c => {
    c.onclick = () => openNewCalEventModal(ui, c.dataset.calday);
  });
  root.querySelectorAll("[data-evedit]").forEach(b => {
    b.onclick = () => { const ev = proj.calendar.find(x => x.id === b.dataset.evedit); if (ev) openNewCalEventModal(ui, ev.date, ev); };
  });
  root.querySelectorAll("[data-evdel]").forEach(b => {
    b.onclick = () => { proj.calendar = proj.calendar.filter(x => x.id !== b.dataset.evdel); store.save(true); };
  });
}
