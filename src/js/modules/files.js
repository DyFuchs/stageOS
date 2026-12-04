import { store } from "../store.js";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

export function openNewFileModal(ui, existing = null) {
  const proj = store.getActiveProject();
  const isEdit = Boolean(existing);
  ui.openModal(isEdit ? "Editar Arquivo / Link" : "Novo Arquivo / Link", `
    <div class="field"><label>Nome do Recurso</label><input type="text" id="mFileName" value="${esc(existing?.name || "")}" placeholder="Ex: Rider Técnico PDF / Pasta Fotos"></div>
    <div class="grid-2">
      <div class="field"><label>Categoria</label>
        <select id="mFileCat">
          ${["Drive / Nuvem","Contrato / Jurídico","Rider / Planta","Bilheteria","Mídia / Design","Planilha"].map(c => `<option ${(existing?.category || "Drive / Nuvem") === c ? "selected" : ""}>${c}</option>`).join("")}
        </select>
      </div>
      <div class="field"><label>URL</label><input type="url" id="mFileUrl" value="${esc(existing?.url || "")}" placeholder="https://..."></div>
    </div>
    <div class="field"><label>Descrição</label><input type="text" id="mFileNotes" value="${esc(existing?.notes || "")}" placeholder="Observações rápidas"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
      <button class="btn btn-ghost" id="mCancel">Cancelar</button>
      <button class="btn btn-neon" id="mSaveFile">${isEdit ? "Salvar Alterações" : "Salvar Link"}</button>
    </div>
  `, (body) => {
    body.querySelector("#mCancel").onclick = () => ui.closeModal();
    body.querySelector("#mSaveFile").onclick = () => {
      const name = body.querySelector("#mFileName").value.trim();
      if (!name) return;
      const data = {
        name,
        category: body.querySelector("#mFileCat").value,
        url: body.querySelector("#mFileUrl").value.trim(),
        notes: body.querySelector("#mFileNotes").value.trim()
      };
      if (isEdit) Object.assign(existing, data);
      else proj.files.unshift({ id: "FL" + Date.now().toString(36), ...data });
      store.save(true);
      ui.closeModal();
      ui.toast(isEdit ? "Arquivo/Link atualizado!" : "Arquivo/Link adicionado!");
    };
  });
}

export function renderFiles(root, ui) {
  const proj = store.getActiveProject();
  root.innerHTML = `
    <div class="grid-3">
      ${proj.files.map(f => `
        <div class="card card-3d" data-collab-id="file-${esc(f.id)}">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
            <span class="chip chip-blue">${esc(f.category)}</span>
            <div style="display:flex;gap:4px;">
              <button class="icon-btn" style="width:26px;height:26px;font-size:11px;" data-fedit="${esc(f.id)}" title="Editar">✎</button>
              <button class="icon-btn" style="width:26px;height:26px;font-size:11px;" data-fdel="${esc(f.id)}" title="Excluir">✕</button>
            </div>
          </div>
          <strong style="display:block;font-size:15px;margin-bottom:6px;">${esc(f.name)}</strong>
          <div style="font-size:12.5px;color:var(--muted);margin-bottom:12px;">${esc(f.notes || f.url || "—")}</div>
          ${f.url ? `<button class="btn btn-sm btn-neon" data-fopen="${esc(f.url)}">↗ Abrir Link</button>` : ""}
        </div>
      `).join("") || `<div class="card" style="color:var(--muted);">Nenhum arquivo ou link cadastrado.</div>`}
    </div>
  `;

  root.querySelectorAll("[data-fopen]").forEach(btn => {
    btn.onclick = () => {
      if (window.electronAPI?.openExternal) window.electronAPI.openExternal(btn.dataset.fopen);
      else window.open(btn.dataset.fopen, "_blank");
    };
  });
  root.querySelectorAll("[data-fedit]").forEach(btn => {
    btn.onclick = () => { const f = proj.files.find(x => x.id === btn.dataset.fedit); if (f) openNewFileModal(ui, f); };
  });
  root.querySelectorAll("[data-fdel]").forEach(btn => {
    btn.onclick = () => { proj.files = proj.files.filter(x => x.id !== btn.dataset.fdel); store.save(true); };
  });
}
