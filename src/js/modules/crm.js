import { store } from "../store.js";

let cSearch = "";
let cCat = "";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

function openExternalLink(url) {
  if (!url) return;
  const full = /^https?:\/\//i.test(url) ? url : `https://${url}`;
  if (window.electronAPI?.openExternal) window.electronAPI.openExternal(full);
  else window.open(full, "_blank");
}

export function openCrmModal(ui, existing = null) {
  const proj = store.getActiveProject();
  if (!proj) return;
  const isEdit = Boolean(existing);

  const state = {
    name: existing?.name || "",
    category: existing?.category || "Artista",
    status: existing?.status || "Negociando",
    rating: Number(existing?.rating || 5),
    email: existing?.email || "",
    phone: existing?.phone || "",
    notes: existing?.notes || "",
    tags: [...(existing?.tags || [])],
    socials: {
      instagram: existing?.socials?.instagram || "",
      whatsapp: existing?.socials?.whatsapp || "",
      website: existing?.socials?.website || "",
      linkedin: existing?.socials?.linkedin || "",
      spotify: existing?.socials?.spotify || ""
    },
    links: structuredClone(existing?.links || [])
  };

  const renderBody = (body) => {
    const hasSocials = Object.values(state.socials).some(Boolean);
    body.innerHTML = `
      <div class="field">
        <label>Nome / Empresa</label>
        <input type="text" id="mCrmName" value="${esc(state.name)}" placeholder="Ex: DJ Convidado / Locadora PA">
      </div>

      <div class="meta-compact-grid" style="grid-template-columns:1fr 1fr auto;">
        <div class="field"><label>Categoria</label>
          <select id="mCrmCat">
            ${["Artista","Fornecedor","Local / Venue","Patrocinador","Staff","Imprensa"].map(c => `<option ${state.category === c ? "selected" : ""}>${c}</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>Status</label>
          <select id="mCrmStatus">
            ${["Confirmado","Negociando","Orçamento","Convidado","Inativo"].map(s => `<option ${state.status === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>
        <div class="field"><label>Nota (${state.rating}/5)</label>
          <div class="star-picker" id="mCrmStars">
            ${[1,2,3,4,5].map(n => `<button type="button" class="star-btn ${n <= state.rating ? "on" : ""}" data-star="${n}" title="${n} estrela(s)">★</button>`).join("")}
          </div>
        </div>
      </div>

      <div class="field">
        <label>Observações & Histórico</label>
        <textarea id="mCrmNotes" rows="5" style="min-height:110px;line-height:1.55;" placeholder="Detalhes de negociação, rider, cachê, condições, horários...">${esc(state.notes)}</textarea>
      </div>

      <details class="crm-details" ${state.email || state.phone ? "open" : ""}>
        <summary>☎ Contato Direto (E-mail & Telefone)</summary>
        <div class="grid-2">
          <div class="field"><label>E-mail</label><input type="email" id="mCrmEmail" value="${esc(state.email)}" placeholder="contato@exemplo.com"></div>
          <div class="field"><label>Telefone / WhatsApp</label><input type="text" id="mCrmPhone" value="${esc(state.phone)}" placeholder="(11) 99999-9999"></div>
        </div>
      </details>

      <details class="crm-details" ${hasSocials || state.links.length ? "open" : ""}>
        <summary>🔗 Redes Sociais & Links Customizáveis (${state.links.length + Object.values(state.socials).filter(Boolean).length})</summary>
        <div class="grid-2" style="margin-bottom:8px;">
          <div class="field"><label>Instagram</label><input type="text" id="mSocIg" value="${esc(state.socials.instagram)}" placeholder="@perfil ou https://instagram.com/..."></div>
          <div class="field"><label>WhatsApp (Link / Número)</label><input type="text" id="mSocWa" value="${esc(state.socials.whatsapp)}" placeholder="https://wa.me/55..."></div>
          <div class="field"><label>Site / Portfólio</label><input type="url" id="mSocWeb" value="${esc(state.socials.website)}" placeholder="https://..."></div>
          <div class="field"><label>LinkedIn</label><input type="url" id="mSocLi" value="${esc(state.socials.linkedin)}" placeholder="https://linkedin.com/in/..."></div>
          <div class="field"><label>Spotify / SoundCloud / YouTube</label><input type="url" id="mSocSp" value="${esc(state.socials.spotify)}" placeholder="https://..."></div>
        </div>

        <div class="section-micro" style="margin-top:8px;">
          <span>LINKS CUSTOMIZÁVEIS</span>
          <button type="button" class="micro-btn" id="btnAddCrmLink">+ Adicionar Link</button>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${state.links.map((lk, idx) => `
            <div style="display:grid;grid-template-columns:130px 1fr auto;gap:6px;align-items:center;">
              <input type="text" data-lk-label="${idx}" value="${esc(lk.label)}" placeholder="Rótulo (ex: Rider)">
              <input type="url" data-lk-url="${idx}" value="${esc(lk.url)}" placeholder="https://...">
              <button type="button" class="icon-btn" style="width:28px;height:28px;font-size:11px;" data-lk-del="${idx}">✕</button>
            </div>
          `).join("") || `<div style="font-size:11.5px;color:var(--muted);">Nenhum link extra adicionado.</div>`}
        </div>
      </details>

      <details class="crm-details" ${state.tags.length ? "open" : ""}>
        <summary>🏷 Tags (${state.tags.length})</summary>
        <div class="tag-box">
          ${state.tags.map((tg, i) => `<span class="chip chip-purple">#${esc(tg)} <button type="button" class="tag-x" data-rm-ctag="${i}">✕</button></span>`).join("")}
          <input type="text" id="mCrmTagInp" placeholder="Digite e pressione Enter ou vírgula...">
        </div>
      </details>

      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
        <button class="btn btn-ghost" id="mCancel">Cancelar</button>
        <button class="btn btn-neon" id="mSaveCrm">${isEdit ? "Salvar Alterações" : "Adicionar Contato"}</button>
      </div>
    `;

    // Bind live state updates
    body.querySelector("#mCrmName").oninput = (e) => { state.name = e.target.value; };
    body.querySelector("#mCrmCat").onchange = (e) => { state.category = e.target.value; };
    body.querySelector("#mCrmStatus").onchange = (e) => { state.status = e.target.value; };
    body.querySelector("#mCrmNotes").oninput = (e) => { state.notes = e.target.value; };
    body.querySelector("#mCrmEmail").oninput = (e) => { state.email = e.target.value; };
    body.querySelector("#mCrmPhone").oninput = (e) => { state.phone = e.target.value; };
    body.querySelector("#mSocIg").oninput = (e) => { state.socials.instagram = e.target.value; };
    body.querySelector("#mSocWa").oninput = (e) => { state.socials.whatsapp = e.target.value; };
    body.querySelector("#mSocWeb").oninput = (e) => { state.socials.website = e.target.value; };
    body.querySelector("#mSocLi").oninput = (e) => { state.socials.linkedin = e.target.value; };
    body.querySelector("#mSocSp").oninput = (e) => { state.socials.spotify = e.target.value; };

    // Star rating picker
    body.querySelectorAll("[data-star]").forEach(btn => {
      btn.onclick = () => {
        state.rating = Number(btn.dataset.star);
        renderBody(body);
      };
    });

    // Custom links
    body.querySelector("#btnAddCrmLink").onclick = () => {
      state.links.push({ label: "", url: "" });
      renderBody(body);
    };
    body.querySelectorAll("[data-lk-label]").forEach(inp => {
      inp.oninput = (e) => { state.links[Number(inp.dataset.lkLabel)].label = e.target.value; };
    });
    body.querySelectorAll("[data-lk-url]").forEach(inp => {
      inp.oninput = (e) => { state.links[Number(inp.dataset.lkUrl)].url = e.target.value; };
    });
    body.querySelectorAll("[data-lk-del]").forEach(btn => {
      btn.onclick = () => { state.links.splice(Number(btn.dataset.lkDel), 1); renderBody(body); };
    });

    // Tags
    const tagInp = body.querySelector("#mCrmTagInp");
    const addTags = (val) => {
      val.split(",").map(x => x.trim().replace(/^#/, "")).filter(Boolean).forEach(v => {
        if (!state.tags.includes(v)) state.tags.push(v);
      });
      renderBody(body);
    };
    tagInp.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === ",") { e.preventDefault(); if (tagInp.value.trim()) addTags(tagInp.value); }
    };
    body.querySelectorAll("[data-rm-ctag]").forEach(btn => {
      btn.onclick = () => { state.tags.splice(Number(btn.dataset.rmCtag), 1); renderBody(body); };
    });

    body.querySelector("#mCancel").onclick = () => ui.closeModal();
    body.querySelector("#mSaveCrm").onclick = () => {
      if (tagInp.value.trim()) state.tags.push(tagInp.value.trim().replace(/^#/, ""));
      const name = state.name.trim();
      if (!name) return ui.toast("Informe o nome do contato.");
      const data = {
        name,
        category: state.category,
        status: state.status,
        rating: state.rating,
        email: state.email.trim(),
        phone: state.phone.trim(),
        notes: state.notes.trim(),
        tags: [...new Set(state.tags)],
        socials: { ...state.socials },
        links: state.links.filter(l => l.url.trim()).map(l => ({ label: l.label.trim() || "Link", url: l.url.trim() }))
      };
      if (isEdit) Object.assign(existing, data);
      else proj.crm.unshift({ id: "C" + Date.now().toString(36), ...data });
      store.save(true);
      ui.closeModal();
      ui.toast(isEdit ? "Contato atualizado!" : "Contato salvo no CRM!");
    };
  };

  ui.openModal(isEdit ? "Editar Contato CRM" : "Novo Contato CRM", "", renderBody);
}

function buildSocialChips(c) {
  const out = [];
  const soc = c.socials || {};
  if (soc.instagram) {
    const u = soc.instagram.startsWith("http") ? soc.instagram : `https://instagram.com/${soc.instagram.replace(/^@/, "")}`;
    out.push({ label: "IG", url: u });
  }
  if (soc.whatsapp) {
    const u = soc.whatsapp.startsWith("http") ? soc.whatsapp : `https://wa.me/${soc.whatsapp.replace(/\D/g, "")}`;
    out.push({ label: "WA", url: u });
  }
  if (soc.website) out.push({ label: "Site", url: soc.website });
  if (soc.linkedin) out.push({ label: "LinkedIn", url: soc.linkedin });
  if (soc.spotify) out.push({ label: "Mídia", url: soc.spotify });
  (c.links || []).forEach(lk => { if (lk.url) out.push({ label: lk.label || "Link", url: lk.url }); });
  return out;
}

export function renderCrm(root, ui) {
  const proj = store.getActiveProject();
  root.innerHTML = `
    <div class="toolbar">
      <div class="toolbar-group">
        <input type="text" id="crmSearch" value="${esc(cSearch)}" placeholder="Buscar artista, fornecedor, tag, nota..." style="width:260px;" data-collab-id="crm-search">
        <select id="crmCat" style="width:190px;">
          <option value="">Todas Categorias</option>
          ${["Artista","Fornecedor","Local / Venue","Patrocinador","Staff","Imprensa"].map(x => `<option ${cCat === x ? "selected" : ""}>${x}</option>`).join("")}
        </select>
      </div>
    </div>
    <div class="grid-3" id="crmGrid"></div>
  `;

  const renderGrid = () => {
    const list = proj.crm.filter(c => {
      if (cCat && c.category !== cCat) return false;
      if (cSearch && !`${c.name} ${c.category} ${c.email} ${c.notes} ${(c.tags||[]).join(" ")}`.toLowerCase().includes(cSearch.toLowerCase())) return false;
      return true;
    });
    const grid = root.querySelector("#crmGrid");
    grid.innerHTML = list.map(c => {
      const rating = Math.max(1, Math.min(5, Number(c.rating || 5)));
      const links = buildSocialChips(c);
      return `
        <div class="card card-3d" data-collab-id="crm-${esc(c.id)}">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;margin-bottom:8px;">
            <div>
              <strong style="font-size:15px;">${esc(c.name)}</strong>
              <div style="font-size:11.5px;color:var(--neon-cyan);margin-top:2px;">${esc(c.category)}</div>
            </div>
            <span class="chip ${c.status === "Confirmado" ? "chip-cyan" : "chip-warn"}">${esc(c.status)}</span>
          </div>
          <div style="font-size:12.5px;color:var(--muted);margin-bottom:8px;">
            ${c.email ? `<div>✉ ${esc(c.email)}</div>` : ""}
            ${c.phone ? `<div>☎ ${esc(c.phone)}</div>` : ""}
          </div>
          ${(c.tags || []).length ? `
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px;">
              ${c.tags.map(tg => `<span class="chip chip-purple" style="font-size:10px;">#${esc(tg)}</span>`).join("")}
            </div>
          ` : ""}
          ${links.length ? `
            <div style="display:flex;flex-wrap:wrap;gap:5px;margin-bottom:9px;">
              ${links.map(lk => `<button type="button" class="micro-btn" data-crm-url="${esc(lk.url)}">↗ ${esc(lk.label)}</button>`).join("")}
            </div>
          ` : ""}
          <div style="font-size:12.5px;margin-bottom:10px;white-space:pre-wrap;">${esc(c.notes || "Sem observações.")}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span style="color:var(--warn);letter-spacing:2px;" title="Nota ${rating}/5">${"★".repeat(rating)}<span style="opacity:0.25;">${"★".repeat(5 - rating)}</span></span>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-sm" data-cedit="${esc(c.id)}">✎ Editar</button>
              <button class="btn btn-sm btn-danger" data-cdel="${esc(c.id)}">✕</button>
            </div>
          </div>
        </div>
      `;
    }).join("") || `<div class="card" style="color:var(--muted);">Nenhum contato encontrado.</div>`;

    grid.querySelectorAll("[data-crm-url]").forEach(btn => {
      btn.onclick = () => openExternalLink(btn.dataset.crmUrl);
    });
    grid.querySelectorAll("[data-cedit]").forEach(btn => {
      btn.onclick = () => { const c = proj.crm.find(x => x.id === btn.dataset.cedit); if (c) openCrmModal(ui, c); };
    });
    grid.querySelectorAll("[data-cdel]").forEach(btn => {
      btn.onclick = () => { proj.crm = proj.crm.filter(x => x.id !== btn.dataset.cdel); store.save(true); };
    });
  };

  root.querySelector("#crmSearch").oninput = (e) => { cSearch = e.target.value; renderGrid(); };
  root.querySelector("#crmCat").onchange = (e) => { cCat = e.target.value; renderGrid(); };
  renderGrid();
}
