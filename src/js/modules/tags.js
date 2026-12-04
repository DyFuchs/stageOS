import { store } from "../store.js";

let tgSearch = "";
let tgType = "";

export function focusTagInManager(tagName) {
  tgSearch = String(tagName || "").trim();
  tgType = "";
  store.state.activeModule = "tags";
  store.save(false);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

const TYPE_META = {
  phase: { label: "Fase", cls: "chip-blue" },
  owner: { label: "Responsável", cls: "chip-cyan" },
  tag:   { label: "Tag Geral", cls: "chip-purple" }
};

function collectAllTags(proj) {
  const map = new Map(); // `${type}::${name}` -> { type, name, refs: [{ module, label }] }
  const add = (type, name, ref) => {
    const clean = String(name || "").trim();
    if (!clean) return;
    const key = `${type}::${clean}`;
    if (!map.has(key)) map.set(key, { key, type, name: clean, refs: [] });
    if (ref) map.get(key).refs.push(ref);
  };

  (proj.customTags || []).forEach(c => add(c.type || "tag", c.name, null));
  (proj.tasks || []).forEach(t => {
    const phs = Array.isArray(t.phases) && t.phases.length ? t.phases : (t.phase ? [t.phase] : []);
    phs.forEach(p => add("phase", p, { module: "Tarefas", label: `${t.id} — ${t.title}` }));
    const ows = Array.isArray(t.owners) && t.owners.length ? t.owners : (t.owner ? t.owner.split(/[,/]/).map(s => s.trim()) : []);
    ows.forEach(o => add("owner", o, { module: "Tarefas", label: `${t.id} — ${t.title}` }));
    (t.tags || []).forEach(tg => add("tag", tg, { module: "Tarefas", label: `${t.id} — ${t.title}` }));
  });
  (proj.finance?.ledger || []).forEach(f => {
    (f.tags || []).forEach(tg => add("tag", tg, { module: "Financeiro", label: `${f.id} — ${f.desc}` }));
  });
  (proj.crm || []).forEach(c => {
    (c.tags || []).forEach(tg => add("tag", tg, { module: "CRM", label: c.name }));
  });

  return Array.from(map.values()).sort((a, b) => b.refs.length - a.refs.length || a.name.localeCompare(b.name));
}

function renameTagGlobally(proj, type, oldName, newName) {
  const clean = newName.trim();
  if (!clean || clean === oldName) return;
  proj.customTags = (proj.customTags || []).map(c => (c.type === type && c.name === oldName) ? { ...c, name: clean } : c);

  if (type === "phase") {
    proj.tasks.forEach(t => {
      const phs = Array.isArray(t.phases) && t.phases.length ? t.phases : (t.phase ? [t.phase] : []);
      t.phases = [...new Set(phs.map(p => p === oldName ? clean : p))];
      t.phase = t.phases[0] || "Geral";
    });
  } else if (type === "owner") {
    proj.tasks.forEach(t => {
      const ows = Array.isArray(t.owners) && t.owners.length ? t.owners : (t.owner ? t.owner.split(/[,/]/).map(s => s.trim()) : []);
      t.owners = [...new Set(ows.map(o => o === oldName ? clean : o))];
      t.owner = t.owners.join(", ");
    });
  } else {
    proj.tasks.forEach(t => { t.tags = [...new Set((t.tags || []).map(x => x === oldName ? clean : x))]; });
    (proj.finance?.ledger || []).forEach(f => { f.tags = [...new Set((f.tags || []).map(x => x === oldName ? clean : x))]; });
    (proj.crm || []).forEach(c => { c.tags = [...new Set((c.tags || []).map(x => x === oldName ? clean : x))]; });
  }
  store.save(true);
}

function deleteTagGlobally(proj, type, name) {
  proj.customTags = (proj.customTags || []).filter(c => !(c.type === type && c.name === name));
  if (type === "phase") {
    proj.tasks.forEach(t => {
      const phs = Array.isArray(t.phases) ? t.phases : (t.phase ? [t.phase] : []);
      t.phases = phs.filter(p => p !== name);
      t.phase = t.phases[0] || "Geral";
    });
  } else if (type === "owner") {
    proj.tasks.forEach(t => {
      const ows = Array.isArray(t.owners) ? t.owners : (t.owner ? t.owner.split(/[,/]/).map(s => s.trim()) : []);
      t.owners = ows.filter(o => o !== name);
      t.owner = t.owners.join(", ");
    });
  } else {
    proj.tasks.forEach(t => { t.tags = (t.tags || []).filter(x => x !== name); });
    (proj.finance?.ledger || []).forEach(f => { f.tags = (f.tags || []).filter(x => x !== name); });
    (proj.crm || []).forEach(c => { c.tags = (c.tags || []).filter(x => x !== name); });
  }
  store.save(true);
}

export function openNewTagModal(ui) {
  const proj = store.getActiveProject();
  ui.openModal("Nova Tag / Fase / Responsável", `
    <div class="field"><label>Tipo</label>
      <select id="ntType">
        <option value="tag">Tag Geral (Tarefas, Financeiro, CRM)</option>
        <option value="phase">Fase de Produção</option>
        <option value="owner">Responsável</option>
      </select>
    </div>
    <div class="field"><label>Nome</label><input type="text" id="ntName" placeholder="Ex: Pós-Produção / Palco Principal"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
      <button class="btn btn-ghost" id="ntCancel">Cancelar</button>
      <button class="btn btn-neon" id="ntSave">Cadastrar</button>
    </div>
  `, (body) => {
    body.querySelector("#ntCancel").onclick = () => ui.closeModal();
    body.querySelector("#ntSave").onclick = () => {
      const name = body.querySelector("#ntName").value.trim();
      const type = body.querySelector("#ntType").value;
      if (!name) return;
      proj.customTags = proj.customTags || [];
      if (!proj.customTags.some(c => c.type === type && c.name === name)) {
        proj.customTags.push({ type, name });
      }
      store.save(true);
      ui.closeModal();
      ui.toast("Tag cadastrada!");
    };
  });
}

export function renderTags(root, ui) {
  const proj = store.getActiveProject();
  const all = collectAllTags(proj);

  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Total de Tags</div><div class="kpi-val">${all.length}</div><div class="kpi-sub">Cruzando todo o projeto</div></div>
      <div class="kpi"><div class="kpi-label">Fases</div><div class="kpi-val c-blue">${all.filter(x => x.type === "phase").length}</div><div class="kpi-sub">Etapas cadastradas</div></div>
      <div class="kpi"><div class="kpi-label">Responsáveis</div><div class="kpi-val c-cyan">${all.filter(x => x.type === "owner").length}</div><div class="kpi-sub">Membros/áreas atribuídas</div></div>
      <div class="kpi"><div class="kpi-label">Tags Gerais</div><div class="kpi-val c-purple">${all.filter(x => x.type === "tag").length}</div><div class="kpi-sub">Tarefas + Financeiro + CRM</div></div>
    </div>

    <div class="toolbar">
      <div class="toolbar-group">
        <input type="text" id="tgSearch" value="${esc(tgSearch)}" placeholder="Buscar tag, fase ou responsável..." style="width:250px;">
        <select id="tgType" style="width:180px;">
          <option value="">Todos os Tipos</option>
          <option value="tag" ${tgType === "tag" ? "selected" : ""}>Tags Gerais</option>
          <option value="phase" ${tgType === "phase" ? "selected" : ""}>Fases</option>
          <option value="owner" ${tgType === "owner" ? "selected" : ""}>Responsáveis</option>
        </select>
      </div>
    </div>

    <div class="grid-3" id="tagsGrid"></div>
  `;

  const renderGrid = () => {
    const list = all.filter(item => {
      if (tgType && item.type !== tgType) return false;
      if (tgSearch && !item.name.toLowerCase().includes(tgSearch.toLowerCase())) return false;
      return true;
    });

    const grid = root.querySelector("#tagsGrid");
    grid.innerHTML = list.map(item => {
      const meta = TYPE_META[item.type] || TYPE_META.tag;
      return `
        <div class="card card-3d" data-collab-id="tagcard-${esc(item.key)}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="chip ${meta.cls}">${meta.label}</span>
            <span class="mono" style="font-size:11.5px;color:var(--muted);">${item.refs.length} uso(s)</span>
          </div>
          <strong style="display:block;font-size:15px;margin-bottom:8px;">${esc(item.name)}</strong>
          <div style="font-size:11.5px;color:var(--muted);margin-bottom:12px;max-height:66px;overflow:hidden;">
            ${item.refs.length
              ? item.refs.slice(0, 3).map(r => `<div>• <strong>${esc(r.module)}:</strong> ${esc(r.label)}</div>`).join("") + (item.refs.length > 3 ? `<div>+${item.refs.length - 3} item(ns)...</div>` : "")
              : "Cadastrada (sem vínculos ainda)"}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn btn-sm" data-tedit="${esc(item.key)}">✎ Renomear</button>
            <button class="btn btn-sm" data-tdup="${esc(item.key)}">⧉ Duplicar</button>
            <button class="btn btn-sm btn-danger" data-tdel="${esc(item.key)}">🗑</button>
          </div>
        </div>
      `;
    }).join("") || `<div class="card" style="color:var(--muted);">Nenhuma tag encontrada.</div>`;

    grid.querySelectorAll("[data-tedit]").forEach(btn => {
      btn.onclick = () => {
        const [type, name] = btn.dataset.tedit.split("::");
        ui.promptModal("Renomear Tag Globalmente", `Novo nome para "${name}" (atualiza em todas as abas)`, name, (newName) => {
          renameTagGlobally(proj, type, name, newName);
          ui.toast(`"${name}" renomeada para "${newName}"!`);
        });
      };
    });
    grid.querySelectorAll("[data-tdup]").forEach(btn => {
      btn.onclick = () => {
        const [type, name] = btn.dataset.tdup.split("::");
        proj.customTags = proj.customTags || [];
        proj.customTags.push({ type, name: `${name} (Cópia)` });
        store.save(true);
        ui.toast("Tag duplicada!");
      };
    });
    grid.querySelectorAll("[data-tdel]").forEach(btn => {
      btn.onclick = () => {
        const [type, name] = btn.dataset.tdel.split("::");
        ui.confirmModal("Excluir Tag Globalmente?", `Remover "${name}" de todas as tarefas, finanças e contatos?`, () => {
          deleteTagGlobally(proj, type, name);
          ui.toast(`Tag "${name}" excluída.`);
        });
      };
    });
  };

  root.querySelector("#tgSearch").oninput = (e) => { tgSearch = e.target.value; renderGrid(); };
  root.querySelector("#tgType").onchange = (e) => { tgType = e.target.value; renderGrid(); };
  renderGrid();
}
