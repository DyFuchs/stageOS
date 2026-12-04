import { store } from "../store.js";
import { extractMentionPillsHtml } from "../mentions.js";

let activeNoteId = null;
const selectedNoteIds = new Set();

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

export function createNewNote(ui) {
  const proj = store.getActiveProject();
  const n = {
    id: "N" + Date.now().toString(36),
    title: "Nova Ata / Anotação",
    category: "Ata",
    pinned: false,
    updatedAt: new Date().toISOString().slice(0, 10),
    content: "# Título da Reunião\n\n- Participantes:\n- Decisões:\n- Próximos passos:"
  };
  proj.notes.unshift(n);
  activeNoteId = n.id;
  store.save(true);
  ui.toast("Nova nota criada!");
}

async function exportNotesTxt(proj, list, ui) {
  const sep = "=".repeat(64);
  const header = [
    `PROJETO / EVENTO: ${proj.name}`,
    `EXPORTADO EM: ${new Date().toLocaleString("pt-BR")}`,
    `TOTAL DE ANOTAÇÕES: ${list.length}`,
    sep,
    ""
  ].join("\n");

  const body = list.map((n, idx) => [
    `[${idx + 1}/${list.length}] ${n.title}`,
    `Categoria: ${n.category || "Geral"}  |  Atualizado em: ${n.updatedAt || "—"}`,
    "-".repeat(64),
    n.content || "",
    "",
    sep,
    ""
  ].join("\n")).join("\n");

  const fullText = header + "\n" + body;
  const filename = `${proj.name.replace(/[^\w\d-]+/g, "_")}_anotacoes_${new Date().toISOString().slice(0, 10)}.txt`;

  if (window.electronAPI?.saveTxt) {
    const res = await window.electronAPI.saveTxt({ filename, text: fullText });
    if (res?.ok) ui.toast(`${list.length} anotação(ões) exportada(s) em TXT!`);
  } else {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([fullText], { type: "text/plain;charset=utf-8;" }));
    a.download = filename;
    a.click();
    ui.toast(`${list.length} anotação(ões) exportada(s) em TXT!`);
  }
}

export function renderNotes(root, ui) {
  const proj = store.getActiveProject();
  const notes = [...proj.notes].sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));

  // Prune selected IDs that no longer exist
  const validIds = new Set(notes.map(n => n.id));
  for (const id of Array.from(selectedNoteIds)) {
    if (!validIds.has(id)) selectedNoteIds.delete(id);
  }

  const current = notes.find(n => n.id === activeNoteId) || notes[0] || null;
  if (current) activeNoteId = current.id;
  const selCount = selectedNoteIds.size;

  root.innerHTML = `
    <div style="display:grid;grid-template-columns:310px minmax(0,1fr);gap:16px;align-items:start;">
      <div class="card" style="padding:12px;">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
          <h3 style="margin:0;">📝 Atas & Notas (${notes.length})</h3>
          ${notes.length ? `<button class="micro-btn" id="btnToggleAllNotes">${selCount === notes.length ? "Limpar" : "Sel. Todas"}</button>` : ""}
        </div>

        ${selCount > 0 ? `
          <div class="batch-bar">
            <strong>${selCount} selecionada(s)</strong>
            <div style="display:flex;gap:5px;flex-wrap:wrap;">
              <button class="btn btn-sm" id="btnBatchDup" title="Duplicar selecionadas">⧉ Duplicar</button>
              <button class="btn btn-sm btn-neon" id="btnBatchExport" title="Exportar selecionadas em um único TXT">⬇ TXT</button>
              <button class="btn btn-sm btn-danger" id="btnBatchDel" title="Excluir selecionadas">🗑</button>
            </div>
          </div>
        ` : ""}

        ${notes.map(n => {
          const isSel = selectedNoteIds.has(n.id);
          return `
            <div data-nid="${esc(n.id)}" data-collab-id="note-item-${esc(n.id)}" style="display:flex;align-items:flex-start;gap:8px;padding:9px 10px;border-radius:8px;cursor:pointer;margin-bottom:6px;border:1px solid ${current?.id === n.id ? "var(--neon-cyan)" : (isSel ? "var(--neon-purple)" : "var(--border)")};background:${current?.id === n.id ? "rgba(0,240,181,0.1)" : (isSel ? "rgba(168,85,247,0.1)" : "transparent")};">
              <input type="checkbox" data-nchk="${esc(n.id)}" ${isSel ? "checked" : ""} style="margin-top:3px;">
              <div style="flex:1;min-width:0;">
                <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;" id="nlist-title-${esc(n.id)}">${n.pinned ? "📌 " : ""}${esc(n.title)}</div>
                <div style="font-size:11px;color:var(--muted);display:flex;justify-content:space-between;margin-top:3px;">
                  <span>${esc(n.category)}</span><span>${esc(n.updatedAt)}</span>
                </div>
              </div>
            </div>
          `;
        }).join("") || `<div style="color:var(--muted);font-size:12.5px;">Nenhuma nota ainda.</div>`}
      </div>

      <div class="card">
        ${current ? `
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap;">
            <input type="text" id="noteTitleInp" data-mentions="1" value="${esc(current.title)}" style="flex:1;font-weight:700;font-size:15px;" data-collab-id="note-title-${esc(current.id)}">
            <select id="noteCatInp" style="width:140px;">
              ${["Ata","Briefing","Rider","Ideia","Checklist"].map(c => `<option ${current.category === c ? "selected" : ""}>${c}</option>`).join("")}
            </select>
            <button class="btn btn-sm" id="btnPinNote">${current.pinned ? "Desafixar" : "📌 Fixar"}</button>
            <button class="btn btn-sm" id="btnDupSingle" title="Duplicar nota">⧉</button>
            <button class="btn btn-sm btn-danger" id="btnDelNote" title="Excluir nota">🗑</button>
          </div>
          <textarea id="noteContentInp" data-mentions="1" rows="18" style="font-family:var(--font-mono);font-size:13px;line-height:1.6;" data-collab-id="note-body-${esc(current.id)}">${esc(current.content)}</textarea>
          <div id="noteMentionBar" style="display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;">${extractMentionPillsHtml(current.title + " " + current.content)}</div>
        ` : `<div style="color:var(--muted);padding:40px;text-align:center;">Clique em "+ Nova Nota" no topo para começar uma ata.</div>`}
      </div>
    </div>
  `;

  // Multi-select bindings
  const btnAll = root.querySelector("#btnToggleAllNotes");
  if (btnAll) {
    btnAll.onclick = () => {
      if (selectedNoteIds.size === notes.length) selectedNoteIds.clear();
      else notes.forEach(n => selectedNoteIds.add(n.id));
      renderNotes(root, ui);
    };
  }
  root.querySelectorAll("[data-nchk]").forEach(chk => {
    chk.onclick = (e) => {
      e.stopPropagation();
      const id = chk.dataset.nchk;
      if (chk.checked) selectedNoteIds.add(id);
      else selectedNoteIds.delete(id);
      renderNotes(root, ui);
    };
  });

  const btnBatchDup = root.querySelector("#btnBatchDup");
  if (btnBatchDup) {
    btnBatchDup.onclick = () => {
      const toDup = notes.filter(n => selectedNoteIds.has(n.id));
      toDup.forEach((n, i) => {
        proj.notes.unshift({
          ...n,
          id: "N" + Date.now().toString(36) + i,
          title: `${n.title} (Cópia)`,
          pinned: false,
          updatedAt: new Date().toISOString().slice(0, 10)
        });
      });
      selectedNoteIds.clear();
      store.save(true);
      ui.toast(`${toDup.length} anotação(ões) duplicada(s)!`);
    };
  }

  const btnBatchExp = root.querySelector("#btnBatchExport");
  if (btnBatchExp) {
    btnBatchExp.onclick = () => {
      const toExp = notes.filter(n => selectedNoteIds.has(n.id));
      if (toExp.length) exportNotesTxt(proj, toExp, ui);
    };
  }

  const btnBatchDel = root.querySelector("#btnBatchDel");
  if (btnBatchDel) {
    btnBatchDel.onclick = () => {
      const cnt = selectedNoteIds.size;
      ui.confirmModal("Excluir anotações selecionadas?", `Deseja remover ${cnt} anotação(ões) permanentemente?`, () => {
        proj.notes = proj.notes.filter(n => !selectedNoteIds.has(n.id));
        selectedNoteIds.clear();
        activeNoteId = null;
        store.save(true);
        ui.toast(`${cnt} anotação(ões) excluída(s).`);
      });
    };
  }

  root.querySelectorAll("[data-nid]").forEach(el => {
    el.onclick = () => { activeNoteId = el.dataset.nid; renderNotes(root, ui); };
  });

  if (current) {
    root.querySelector("#noteTitleInp").oninput = (e) => {
      current.title = e.target.value;
      current.updatedAt = new Date().toISOString().slice(0,10);
      const listEl = root.querySelector(`#nlist-title-${CSS.escape(current.id)}`);
      if (listEl) listEl.textContent = (current.pinned ? "📌 " : "") + current.title;
      store.save(true, true);
    };
    root.querySelector("#noteCatInp").onchange = (e) => { current.category = e.target.value; store.save(true); };
    root.querySelector("#noteContentInp").oninput = (e) => {
      current.content = e.target.value;
      current.updatedAt = new Date().toISOString().slice(0,10);
      const mb = root.querySelector("#noteMentionBar"); if (mb) mb.innerHTML = extractMentionPillsHtml(current.title + " " + current.content);
      store.save(true, true);
    };
    root.querySelector("#btnPinNote").onclick = () => { current.pinned = !current.pinned; store.save(true); };
    root.querySelector("#btnDupSingle").onclick = () => {
      const copy = { ...current, id: "N" + Date.now().toString(36), title: `${current.title} (Cópia)`, pinned: false };
      proj.notes.unshift(copy);
      activeNoteId = copy.id;
      store.save(true);
      ui.toast("Anotação duplicada!");
    };
    root.querySelector("#btnDelNote").onclick = () => {
      proj.notes = proj.notes.filter(x => x.id !== current.id);
      activeNoteId = null;
      store.save(true);
    };
  }
}
