import { store } from "../store.js";

let finTab = "overview";
let fSearch = "";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}
function fmtBRL(v) {
  return Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function openNewFinanceModal(ui, existing = null) {
  const proj = store.getActiveProject();
  const isEdit = Boolean(existing);
  const splitKey = existing
    ? `${existing.splitEvent}|${existing.splitPartner}`
    : "1|0";
  ui.openModal(isEdit ? `Editar Lançamento ${existing.id}` : "Novo Lançamento Financeiro", `
    <div class="field"><label>Descrição</label><input type="text" id="mFinDesc" value="${esc(existing?.desc || "")}" placeholder="Ex: Passagens, Cachê, Venda Pix..." data-collab-id="modal-fin-desc"></div>
    <div class="grid-2">
      <div class="field"><label>Valor (negativo = gasto, positivo = entrada)</label><input type="number" step="0.01" id="mFinVal" value="${existing ? existing.amount : ""}" placeholder="-150.00"></div>
      <div class="field"><label>Data</label><input type="date" id="mFinDate" value="${esc(existing?.date || proj.date)}"></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>Quem pagou / Origem</label><input type="text" id="mFinPayer" value="${esc(existing?.payer || "")}" placeholder="Ex: Produtor A, Bilheteria"></div>
      <div class="field"><label>Rateio / Centro de Custo</label>
        <select id="mFinSplit">
          <option value="1|0|Evento" ${splitKey === "1|0" ? "selected" : ""}>100% Evento</option>
          <option value="0|1|Parceiro" ${splitKey === "0|1" ? "selected" : ""}>100% ${esc(proj.partnerLabel || "Parceiro")} (Ressarcível)</option>
          <option value="0.5|0.5|Evento + Parceiro" ${splitKey === "0.5|0.5" ? "selected" : ""}>50% Evento / 50% ${esc(proj.partnerLabel || "Parceiro")}</option>
          <option value="0.5|0|Evento + Próprio" ${splitKey === "0.5|0" ? "selected" : ""}>50% Evento / 50% Próprio</option>
        </select>
      </div>
    </div>
    <div class="field"><label>Tags (vírgula)</label><input type="text" id="mFinTags" value="${esc((existing?.tags || []).join(", "))}" placeholder="Transporte, Merch, Marketing"></div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
      <button class="btn btn-ghost" id="mCancel">Cancelar</button>
      <button class="btn btn-neon" id="mSaveFin">${isEdit ? "Salvar Alterações" : "Salvar Lançamento"}</button>
    </div>
  `, (body) => {
    body.querySelector("#mCancel").onclick = () => ui.closeModal();
    body.querySelector("#mSaveFin").onclick = () => {
      const desc = body.querySelector("#mFinDesc").value.trim();
      const amount = parseFloat(body.querySelector("#mFinVal").value);
      if (!desc || isNaN(amount)) return;
      const [se, sp, ref] = body.querySelector("#mFinSplit").value.split("|");
      const data = {
        date: body.querySelector("#mFinDate").value || proj.date,
        desc,
        payer: body.querySelector("#mFinPayer").value.trim() || "Equipe",
        ref,
        splitEvent: parseFloat(se),
        splitPartner: parseFloat(sp),
        amount,
        tags: body.querySelector("#mFinTags").value.split(",").map(x => x.trim()).filter(Boolean)
      };
      if (isEdit) Object.assign(existing, data);
      else proj.finance.ledger.unshift({ id: "F" + (proj.finance.ledger.length + 1).toString().padStart(2, "0"), valid: true, ...data });
      store.save(true);
      ui.closeModal();
      ui.toast(isEdit ? "Lançamento atualizado!" : "Lançamento registrado!");
    };
  });
}

function openPromoterModal(ui, fin, existing = null) {
  const isEdit = Boolean(existing);
  ui.openModal(isEdit ? "Editar Promoter" : "Novo Promoter", `
    <div class="grid-2">
      <div class="field"><label>Nome do Promoter</label><input type="text" id="mpName" value="${esc(existing?.name || "")}" placeholder="Ex: Kaua / Musah"></div>
      <div class="field"><label>Código UTM / Cupom</label><input type="text" id="mpUtm" value="${esc(existing?.utm || "")}" placeholder="Ex: prom-03"></div>
    </div>
    <div class="grid-3">
      <div class="field"><label>Comissão (%)</label><input type="number" id="mpRate" step="0.5" value="${existing ? existing.rate : 15}"></div>
      <div class="field"><label>Ingressos</label><input type="number" id="mpTickets" value="${existing ? existing.tickets : 0}"></div>
      <div class="field"><label>Bruto (R$)</label><input type="number" id="mpGross" step="0.01" value="${existing ? existing.gross : 0}"></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
      <button class="btn btn-ghost" id="mCancel">Cancelar</button>
      <button class="btn btn-neon" id="mSaveProm">${isEdit ? "Salvar" : "Adicionar Promoter"}</button>
    </div>
  `, (body) => {
    body.querySelector("#mCancel").onclick = () => ui.closeModal();
    body.querySelector("#mSaveProm").onclick = () => {
      const name = body.querySelector("#mpName").value.trim();
      if (!name) return;
      const data = {
        name,
        utm: body.querySelector("#mpUtm").value.trim() || name.toLowerCase().replace(/\s+/g, "-"),
        rate: parseFloat(body.querySelector("#mpRate").value) || 0,
        tickets: parseInt(body.querySelector("#mpTickets").value || "0", 10),
        gross: parseFloat(body.querySelector("#mpGross").value) || 0
      };
      if (isEdit) Object.assign(existing, data);
      else fin.promoters.push({ id: "PR" + Date.now().toString(36), active: true, ...data });
      store.save(true);
      ui.closeModal();
      ui.toast(isEdit ? "Promoter atualizado!" : "Promoter adicionado!");
    };
  });
}

function openLotModal(ui, fin, existing = null) {
  const isEdit = Boolean(existing);
  ui.openModal(isEdit ? "Editar Lote de Ingressos" : "Novo Lote de Ingressos", `
    <div class="field"><label>Nome do Lote</label><input type="text" id="mlTitle" value="${esc(existing?.title || "")}" placeholder="Ex: Lote 3 — Porta"></div>
    <div class="grid-2">
      <div class="field"><label>Quantidade Vendida</label><input type="number" id="mlSold" value="${existing ? existing.sold : 0}"></div>
      <div class="field"><label>Preço Unitário (R$)</label><input type="number" id="mlPrice" step="0.01" value="${existing ? existing.price : 30}"></div>
    </div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px;">
      <button class="btn btn-ghost" id="mCancel">Cancelar</button>
      <button class="btn btn-neon" id="mSaveLot">${isEdit ? "Salvar" : "Adicionar Lote"}</button>
    </div>
  `, (body) => {
    body.querySelector("#mCancel").onclick = () => ui.closeModal();
    body.querySelector("#mSaveLot").onclick = () => {
      const title = body.querySelector("#mlTitle").value.trim();
      if (!title) return;
      const data = {
        title,
        sold: parseInt(body.querySelector("#mlSold").value || "0", 10),
        price: parseFloat(body.querySelector("#mlPrice").value) || 0
      };
      if (isEdit) Object.assign(existing, data);
      else fin.lots.push({ id: "L" + Date.now().toString(36), ...data });
      store.save(true);
      ui.closeModal();
      ui.toast(isEdit ? "Lote atualizado!" : "Lote adicionado!");
    };
  });
}

export function renderFinance(root, ui) {
  const proj = store.getActiveProject();
  const fin = proj.finance;
  const ledger = fin.ledger || [];
  const promoters = fin.promoters || [];
  const lots = fin.lots || [];

  let totalIn = 0, totalOutEvent = 0, totalPartner = 0, invalidSum = 0;
  const byPayer = new Map();

  ledger.forEach(item => {
    if (!item.valid) { invalidSum += item.amount; return; }
    const evPart = item.amount * (item.splitEvent ?? 1);
    const ptPart = item.amount * (item.splitPartner ?? 0);
    if (item.amount > 0) {
      totalIn += evPart;
    } else {
      totalOutEvent += evPart;
      totalPartner += ptPart;
      const cur = byPayer.get(item.payer) || { total: 0, ev: 0, pt: 0, own: 0 };
      const absV = Math.abs(item.amount);
      const absEv = Math.abs(evPart);
      const absPt = Math.abs(ptPart);
      cur.total += absV; cur.ev += absEv; cur.pt += absPt;
      cur.own += Math.max(0, absV - absEv - absPt);
      byPayer.set(item.payer, cur);
    }
  });

  const promComm = promoters.reduce((a, p) => a + (p.active ? p.gross * (p.rate / 100) : 0), 0);
  const netBalance = totalIn + totalOutEvent - (fin.deductPromoters ? promComm : 0);

  root.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi"><div class="kpi-label">Entradas (Evento)</div><div class="kpi-val c-pos">${fmtBRL(totalIn)}</div><div class="kpi-sub">Receitas válidas</div></div>
      <div class="kpi"><div class="kpi-label">Gastos do Evento</div><div class="kpi-val c-neg">${fmtBRL(totalOutEvent)}</div><div class="kpi-sub">Custos válidos</div></div>
      <div class="kpi">
        <div class="kpi-label">Saldo Líquido</div>
        <div class="kpi-val ${netBalance >= 0 ? "c-pos" : "c-neg"}">${fmtBRL(netBalance)}</div>
        <label style="font-size:11px;color:var(--muted);display:flex;align-items:center;gap:5px;margin-top:4px;cursor:pointer;">
          <input type="checkbox" id="chkDeductProm" ${fin.deductPromoters ? "checked" : ""}> Abater promoters (${fmtBRL(promComm)})
        </label>
      </div>
      <div class="kpi"><div class="kpi-label">${esc(proj.partnerLabel || "Parceiro / Terceiro")}</div><div class="kpi-val c-purple">${fmtBRL(Math.abs(totalPartner))}</div><div class="kpi-sub">A ressarcir separadamente</div></div>
      <div class="kpi"><div class="kpi-label">Não Válidos / Pendentes</div><div class="kpi-val">${fmtBRL(invalidSum)}</div><div class="kpi-sub">Fora do fechamento</div></div>
    </div>

    <div class="toolbar">
      <div class="seg-control">
        <button class="seg-btn ${finTab === "overview" ? "active" : ""}" id="ftOv">📊 Acerto de Contas</button>
        <button class="seg-btn ${finTab === "ledger" ? "active" : ""}" id="ftLed">💸 Lançamentos (${ledger.length})</button>
        <button class="seg-btn ${finTab === "tickets" ? "active" : ""}" id="ftTkt">🎟️ Bilheteria & Promoters</button>
      </div>
      <div class="toolbar-group">
        <button class="btn btn-sm" id="btnExportFinCsv">⬇ Exportar CSV</button>
      </div>
    </div>

    <div id="finBody"></div>
  `;

  root.querySelector("#chkDeductProm").onchange = (e) => { fin.deductPromoters = e.target.checked; store.save(true); };
  root.querySelector("#ftOv").onclick = () => { finTab = "overview"; renderFinance(root, ui); };
  root.querySelector("#ftLed").onclick = () => { finTab = "ledger"; renderFinance(root, ui); };
  root.querySelector("#ftTkt").onclick = () => { finTab = "tickets"; renderFinance(root, ui); };
  root.querySelector("#btnExportFinCsv").onclick = () => {
    const rows = [["ID","Data","Descrição","Quem Pagou","Referente","Válido","Valor","Parte Evento","Parte Parceiro"]];
    ledger.forEach(x => rows.push([x.id, x.date, x.desc, x.payer, x.ref, x.valid ? "Sim" : "Não", x.amount, x.amount*x.splitEvent, x.amount*x.splitPartner]));
    const csv = "\uFEFF" + rows.map(r => r.map(c => `"${String(c).replace(/"/g,'""')}"`).join(";")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    a.download = `${proj.name.replace(/\s+/g, "_")}_financeiro.csv`;
    a.click();
    ui.toast("CSV financeiro exportado!");
  };

  const body = root.querySelector("#finBody");

  if (finTab === "overview") {
    const payers = Array.from(byPayer.entries()).sort((a, b) => b[1].total - a[1].total);
    body.innerHTML = `
      <div class="card">
        <h3>👥 Reembolso / Acerto por Pessoa (Gastos Válidos)</h3>
        <div class="table-wrap" style="border:none;">
          <table>
            <thead><tr><th>Quem pagou</th><th class="num">Total Pago</th><th class="num">Ressarc. Evento</th><th class="num">Ressarc. ${esc(proj.partnerLabel || "Parceiro")}</th><th class="num">Parte Própria</th></tr></thead>
            <tbody>
              ${payers.length ? payers.map(([p, d]) => `
                <tr data-collab-id="payer-${esc(p)}">
                  <td><strong>${esc(p)}</strong></td>
                  <td class="num">${fmtBRL(d.total)}</td>
                  <td class="num c-blue">${fmtBRL(d.ev)}</td>
                  <td class="num c-purple">${fmtBRL(d.pt)}</td>
                  <td class="num" style="color:var(--muted);">${fmtBRL(d.own)}</td>
                </tr>
              `).join("") : `<tr><td colspan="5" style="text-align:center;color:var(--muted);">Nenhum gasto válido registrado.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  } else if (finTab === "ledger") {
    body.innerHTML = `
      <div style="margin-bottom:10px;"><input type="text" id="finSearchInput" value="${esc(fSearch)}" placeholder="Filtrar lançamentos por descrição, pagador ou tag..." style="max-width:340px;" data-collab-id="fin-search"></div>
      <div class="table-wrap"><table><thead><tr><th>Válido</th><th>Data</th><th>Descrição</th><th>Pagador</th><th>Rateio</th><th class="num">Valor</th><th class="num">Evento</th><th class="num">Parceiro</th><th></th></tr></thead><tbody id="finLedgerTbody"></tbody></table></div>
    `;
    const renderRows = () => {
      const list = ledger.filter(x => !fSearch || `${x.desc} ${x.payer} ${x.ref} ${(x.tags||[]).join(" ")}`.toLowerCase().includes(fSearch.toLowerCase()));
      const tb = body.querySelector("#finLedgerTbody");
      tb.innerHTML = list.map(x => `
        <tr style="${x.valid ? "" : "opacity:0.45;"}" data-collab-id="fin-${esc(x.id)}">
          <td><input type="checkbox" ${x.valid ? "checked" : ""} data-fv="${esc(x.id)}"></td>
          <td class="mono">${esc(x.date)}</td>
          <td>${esc(x.desc)}</td>
          <td><strong>${esc(x.payer)}</strong></td>
          <td><span class="chip">${esc(x.ref)}</span></td>
          <td class="num ${x.amount >= 0 ? "c-pos" : "c-neg"}">${fmtBRL(x.amount)}</td>
          <td class="num">${x.valid ? fmtBRL(x.amount * x.splitEvent) : "—"}</td>
          <td class="num c-purple">${x.valid && x.splitPartner ? fmtBRL(x.amount * x.splitPartner) : "—"}</td>
          <td style="white-space:nowrap;">
            <button class="icon-btn" style="width:26px;height:26px;font-size:11px;display:inline-grid;" data-fedit="${esc(x.id)}" title="Editar">✎</button>
            <button class="icon-btn" style="width:26px;height:26px;font-size:11px;display:inline-grid;" data-fdel="${esc(x.id)}" title="Excluir">✕</button>
          </td>
        </tr>
      `).join("") || `<tr><td colspan="9" style="text-align:center;color:var(--muted);">Nenhum lançamento encontrado.</td></tr>`;
      tb.querySelectorAll("[data-fv]").forEach(chk => {
        chk.onchange = () => { const it = ledger.find(x => x.id === chk.dataset.fv); if (it) { it.valid = chk.checked; store.save(true); } };
      });
      tb.querySelectorAll("[data-fedit]").forEach(btn => {
        btn.onclick = () => { const it = ledger.find(x => x.id === btn.dataset.fedit); if (it) openNewFinanceModal(ui, it); };
      });
      tb.querySelectorAll("[data-fdel]").forEach(btn => {
        btn.onclick = () => { fin.ledger = ledger.filter(x => x.id !== btn.dataset.fdel); store.save(true); };
      });
    };
    body.querySelector("#finSearchInput").oninput = (e) => { fSearch = e.target.value; renderRows(); };
    renderRows();
  } else {
    body.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <h3>📣 Promoters & Comissões <button class="btn btn-sm" id="btnAddProm">+ Promoter</button></h3>
          <div class="table-wrap" style="border:none;">
            <table style="min-width:460px;">
              <thead><tr><th>Ativo</th><th>Promoter</th><th class="num">%</th><th class="num">Ing.</th><th class="num">Bruto</th><th class="num">Comissão</th><th></th></tr></thead>
              <tbody>
                ${promoters.map(p => `
                  <tr data-collab-id="prom-${esc(p.id)}">
                    <td><input type="checkbox" ${p.active ? "checked" : ""} data-pact="${esc(p.id)}"></td>
                    <td><strong>${esc(p.name)}</strong><div style="font-size:11px;color:var(--muted);">${esc(p.utm)}</div></td>
                    <td class="num"><input type="number" value="${p.rate}" step="0.5" style="width:58px;padding:4px;text-align:right;" data-prate="${esc(p.id)}"></td>
                    <td class="num">${p.tickets}</td>
                    <td class="num">${fmtBRL(p.gross)}</td>
                    <td class="num c-purple">${fmtBRL(p.active ? p.gross * (p.rate / 100) : 0)}</td>
                    <td style="white-space:nowrap;">
                      <button class="icon-btn" style="width:24px;height:24px;font-size:10px;display:inline-grid;" data-pedit="${esc(p.id)}" title="Editar">✎</button>
                      <button class="icon-btn" style="width:24px;height:24px;font-size:10px;display:inline-grid;" data-pdel="${esc(p.id)}" title="Excluir">✕</button>
                    </td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
        <div class="card">
          <h3>🎫 Lotes de Ingressos <button class="btn btn-sm" id="btnAddLot">+ Lote</button></h3>
          ${lots.map(l => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:9px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:8px;">
              <div><strong>${esc(l.title)}</strong><div style="font-size:11.5px;color:var(--muted);">${l.sold} vendidos × ${fmtBRL(l.price)}</div></div>
              <div style="display:flex;align-items:center;gap:6px;">
                <strong class="mono c-pos">${fmtBRL(l.sold * l.price)}</strong>
                <button class="icon-btn" style="width:24px;height:24px;font-size:10px;" data-ledit="${esc(l.id)}" title="Editar">✎</button>
                <button class="icon-btn" style="width:24px;height:24px;font-size:10px;" data-ldel="${esc(l.id)}" title="Excluir">✕</button>
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    `;
    body.querySelector("#btnAddProm").onclick = () => openPromoterModal(ui, fin);
    body.querySelector("#btnAddLot").onclick = () => openLotModal(ui, fin);
    body.querySelectorAll("[data-pact]").forEach(c => { c.onchange = () => { const p = promoters.find(x => x.id === c.dataset.pact); if (p) { p.active = c.checked; store.save(true); } }; });
    body.querySelectorAll("[data-prate]").forEach(inp => { inp.onchange = () => { const p = promoters.find(x => x.id === inp.dataset.prate); if (p) { p.rate = parseFloat(inp.value) || 0; store.save(true); } }; });
    body.querySelectorAll("[data-pedit]").forEach(b => { b.onclick = () => { const p = promoters.find(x => x.id === b.dataset.pedit); if (p) openPromoterModal(ui, fin, p); }; });
    body.querySelectorAll("[data-pdel]").forEach(b => { b.onclick = () => { fin.promoters = promoters.filter(x => x.id !== b.dataset.pdel); store.save(true); }; });
    body.querySelectorAll("[data-ledit]").forEach(b => { b.onclick = () => { const l = lots.find(x => x.id === b.dataset.ledit); if (l) openLotModal(ui, fin, l); }; });
    body.querySelectorAll("[data-ldel]").forEach(b => { b.onclick = () => { fin.lots = lots.filter(x => x.id !== b.dataset.ldel); store.save(true); }; });
  }
}
