import { store } from "../store.js";
import { MODULE_CATALOG, COLOR_PRESETS } from "../templates.js";
import { collab } from "../collab.js";

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
}

export function renderSettings(root, ui, appInfo, updaterState) {
  const { settings, layoutProfiles } = store.state;
  const sess = store.session;
  const activeProf = store.getActiveProfile();
  const lanHint = appInfo.localIPs?.length
    ? `ws://${appInfo.localIPs[0]}:${appInfo.serverPort || 8787}`
    : `ws://localhost:${appInfo.serverPort || 8787}`;

  root.innerHTML = `
    <div class="grid-2">
      <!-- Perfil, Host & Colaboração -->
      <div class="card">
        <h3>👤 Perfil, Host & Salas Colaborativas</h3>
        <div class="info-banner" style="margin-bottom:12px;">
          ${appInfo.serverRunning
            ? `<strong>🟢 Host Ativo!</strong> Passe para sua equipe:<br>Endereço: <span class="mono">${esc(lanHint)}</span> (ou <span class="mono">ws://localhost:${appInfo.serverPort}</span> neste PC)<br>Sala: <strong class="mono">${esc(appInfo.hostRoom)}</strong> • Senha: <strong>${appInfo.hasPassword ? "Protegida 🔒" : "Sem senha"}</strong>`
            : `<strong>Testar no mesmo PC:</strong> 1) Crie um projeto ou carregue um template e clique em <em>▶ Hospedar Sala</em>. 2) Clique em <em>⧉ Janela 2 (Zerada)</em>. 3) Na Janela 2, clique em <em>⚡ Entrar em Sala</em>.`}
        </div>
        <div class="grid-2" style="margin-bottom:10px;">
          <div class="field"><label>Seu Nome</label><input type="text" id="setUserName" value="${esc(sess.name)}" data-collab-id="set-user-name"></div>
          <div class="field"><label>Cor do Highlight</label><input type="color" id="setUserColor" value="${esc(sess.color)}" style="height:36px;padding:2px;"></div>
        </div>
        <div class="grid-3" style="margin-bottom:10px;">
          <div class="field"><label>Nome da Sala</label><input type="text" id="setRoom" value="${esc(settings.collabRoom)}" placeholder="sala-producao"></div>
          <div class="field"><label>Senha da Sala</label><input type="text" id="setPass" value="${esc(settings.collabPassword || "")}" placeholder="Opcional"></div>
          <div class="field"><label>Tempo do Highlight</label>
            <select id="setHlTimeout">
              <option value="5"  ${Number(settings.highlightTimeoutSec) === 5  ? "selected" : ""}>5 segundos</option>
              <option value="15" ${Number(settings.highlightTimeoutSec) === 15 ? "selected" : ""}>15 segundos</option>
              <option value="30" ${Number(settings.highlightTimeoutSec) === 30 ? "selected" : ""}>30 segundos (Padrão)</option>
              <option value="60" ${Number(settings.highlightTimeoutSec) === 60 ? "selected" : ""}>1 minuto (60s)</option>
            </select>
          </div>
        </div>
        <div class="toolbar-group">
          <button class="btn btn-neon btn-sm" id="btnToggleHost">${appInfo.serverRunning ? "⏹ Parar Host" : "▶ Hospedar Sala (Este PC)"}</button>
          <button class="btn btn-sm" id="btnOpenJoinModal">⚡ Entrar em Outra Sala</button>
          <button class="btn btn-sm" id="btnOpenSecondWin">⧉ Janela 2 (Zerada)</button>
        </div>
      </div>

      <!-- Aparência, Presets de Cores, Zoom & Tela -->
      <div class="card">
        <h3>🎨 Aparência, Cores, Fonte & Tela</h3>
        <div class="grid-2" style="margin-bottom:10px;">
          <div class="field"><label>Modo</label>
            <select id="setTheme">
              <option value="dark" ${settings.theme === "dark" ? "selected" : ""}>Dark Minimalista Neon</option>
              <option value="light" ${settings.theme === "light" ? "selected" : ""}>Light Claro</option>
            </select>
          </div>
          <div class="field"><label>Modo de Tela</label>
            <select id="setScreenMode">
              <option value="windowed" ${settings.screenMode === "windowed" ? "selected" : ""}>Janela Padrão (1380×880)</option>
              <option value="fullscreen" ${settings.screenMode === "fullscreen" ? "selected" : ""}>Tela Cheia (Fullscreen)</option>
              <option value="compact" ${settings.screenMode === "compact" ? "selected" : ""}>Compacto (960×680)</option>
            </select>
          </div>
        </div>
        <div class="field" style="margin-bottom:12px;">
          <label>Preset de Cores do Tema</label>
          <div class="preset-swatch-grid">
            ${COLOR_PRESETS.map(pr => `
              <button type="button" class="preset-pill ${(settings.colorPreset || "cyber-mint") === pr.id ? "active" : ""}" data-preset-pick="${pr.id}">
                <span class="preset-dot" style="background:linear-gradient(135deg,${pr.c1},${pr.c2});"></span>
                ${esc(pr.name)}
              </button>
            `).join("")}
          </div>
        </div>
        <div class="grid-2">
          <div class="field">
            <label>Fonte: <strong class="mono" id="lblFontVal">${settings.fontSize}px</strong></label>
            <input type="range" id="setFontSize" min="12" max="18" step="1" value="${settings.fontSize}">
          </div>
          <div class="field">
            <label>Zoom: <strong class="mono" id="lblZoomVal">${Math.round(settings.zoom * 100)}%</strong></label>
            <input type="range" id="setZoom" min="0.8" max="1.4" step="0.05" value="${settings.zoom}">
          </div>
        </div>
      </div>

      <!-- Perfis de Organização de Módulos -->
      <div class="card">
        <h3>🧩 Perfis de Organização de Módulos <button class="btn btn-sm" id="btnNewProfile">+ Novo Perfil</button></h3>
        <div class="field" style="margin-bottom:10px;">
          <label>Perfil Ativo</label>
          <select id="setProfSelect">
            ${layoutProfiles.map(p => `<option value="${esc(p.id)}" ${p.id === activeProf.id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}
          </select>
        </div>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${MODULE_CATALOG.map(m => {
            const enabled = activeProf.modules.includes(m.id);
            const isSettings = m.id === "settings";
            return `
              <label style="display:flex;justify-content:space-between;align-items:center;padding:7px 10px;border:1px solid var(--border);border-radius:8px;cursor:pointer;">
                <span>${m.icon} ${esc(m.label)}</span>
                <input type="checkbox" data-pmod="${m.id}" ${enabled ? "checked" : ""} ${isSettings ? "disabled" : ""}>
              </label>
            `;
          }).join("")}
        </div>
      </div>

      <!-- Atualizações & Banco -->
      <div class="card">
        <h3>🔄 Atualizações (GitHub) & Banco de Dados</h3>
        <div style="padding:10px 12px;border:1px solid var(--border);border-radius:9px;margin-bottom:12px;background:rgba(0,0,0,0.18);">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
            <strong>Versão Instalada: <span class="mono c-cyan">v${esc(appInfo.version)}</span></strong>
            <label style="font-size:12px;display:flex;align-items:center;gap:5px;cursor:pointer;">
              <input type="checkbox" id="setAutoUpd" ${settings.autoUpdate ? "checked" : ""}> Auto-check
            </label>
          </div>
          <div style="font-size:12px;color:var(--muted);margin-bottom:10px;" id="updMsg">${esc(updaterState.message || "Pronto para verificar atualizações no GitHub.")}</div>
          <div class="toolbar-group">
            <button class="btn btn-sm btn-neon" id="btnCheckUpd">↻ Procurar Atualizações no GitHub</button>
            ${updaterState.state === "downloaded" ? `<button class="btn btn-sm" id="btnInstallUpd">⚡ Reiniciar e Instalar</button>` : ""}
          </div>
        </div>

        <div class="section-micro"><span>DADOS & DEMONSTRAÇÃO</span></div>
        <div class="toolbar-group">
          <button class="btn btn-sm" id="btnLoadDemo">📦 Carregar Pacote Demo</button>
          <button class="btn btn-sm" id="btnExportDb">💾 Exportar JSON</button>
          <button class="btn btn-sm" id="btnImportDb">📂 Importar JSON</button>
          <button class="btn btn-sm btn-danger" id="btnResetDb">↺ Zerar Tudo</button>
        </div>
      </div>
    </div>
  `;

  root.querySelector("#setHlTimeout").onchange = (e) => {
    settings.highlightTimeoutSec = Number(e.target.value) || 30;
    store.save(false, true);
    ui.toast(`Highlights expiram após ${settings.highlightTimeoutSec}s.`);
  };

  root.querySelectorAll("[data-preset-pick]").forEach(btn => {
    btn.onclick = () => {
      settings.colorPreset = btn.dataset.presetPick;
      ui.applySettings();
      store.save(false);
    };
  });

  root.querySelector("#btnToggleHost").onclick = async () => {
    if (!window.electronAPI?.startCollabHost) return ui.toast("Disponível no app Desktop Electron.");
    if (appInfo.serverRunning) {
      await window.electronAPI.stopCollabHost();
      collab.disconnect();
      appInfo.serverRunning = false;
      ui.toast("Host encerrado.");
      store.save(false);
      return;
    }

    const room = root.querySelector("#setRoom").value.trim() || "sala-producao";
    const password = root.querySelector("#setPass").value;
    store.session.name = root.querySelector("#setUserName").value.trim() || "Host";
    store.session.color = root.querySelector("#setUserColor").value;
    if (!store.session.isTestPeer) {
      store.state.user.name = store.session.name;
      store.state.user.color = store.session.color;
    }
    settings.collabRoom = room;
    settings.collabPassword = password;

    const res = await window.electronAPI.startCollabHost({
      port: 8787,
      room,
      password,
      initialState: { projects: store.state.projects, activeProjectId: store.state.activeProjectId }
    });
    if (!res.ok) return ui.toast(res.message || "Erro ao abrir porta 8787.");

    appInfo.serverRunning = true;
    appInfo.serverPort = res.port;
    appInfo.hostRoom = res.room;
    appInfo.hasPassword = res.hasPassword;
    appInfo.localIPs = res.ips || [];

    const joinRes = await collab.connectToRoom({
      url: `ws://localhost:${res.port}`,
      room,
      password,
      isHost: true
    });
    if (joinRes.ok) {
      ui.playRoomEntryAnimation({
        room,
        userName: store.session.name,
        projectCount: store.state.projects.length,
        isHost: true
      });
    }
    store.save(false);
  };

  root.querySelector("#btnOpenJoinModal").onclick = () => ui.openJoinRoomModal();
  root.querySelector("#btnOpenSecondWin").onclick = () => {
    if (window.electronAPI?.openNewWindow) window.electronAPI.openNewWindow(true);
    else window.open(window.location.href + "?peer=2&clean=1", "_blank");
  };

  root.querySelector("#setTheme").onchange = (e) => { settings.theme = e.target.value; store.save(false); ui.applySettings(); };
  root.querySelector("#setScreenMode").onchange = (e) => { settings.screenMode = e.target.value; store.save(false); window.electronAPI?.setWindowMode?.(settings.screenMode); };
  root.querySelector("#setFontSize").oninput = (e) => {
    settings.fontSize = Number(e.target.value);
    root.querySelector("#lblFontVal").textContent = `${settings.fontSize}px`;
    ui.applySettings();
    store.save(false, true);
  };
  root.querySelector("#setZoom").oninput = (e) => {
    settings.zoom = Number(e.target.value);
    root.querySelector("#lblZoomVal").textContent = `${Math.round(settings.zoom * 100)}%`;
    ui.applySettings();
    store.save(false, true);
  };
  root.querySelector("#setAutoUpd").onchange = (e) => { settings.autoUpdate = e.target.checked; store.save(false, true); };

  root.querySelector("#setProfSelect").onchange = (e) => { store.state.activeProfileId = e.target.value; store.save(false); };
  root.querySelector("#btnNewProfile").onclick = () => {
    ui.promptModal("Novo Perfil de Módulos", "Nome do perfil", "Ex: Equipe Técnica / Backstage", (name) => {
      const id = "prof-" + Date.now().toString(36);
      layoutProfiles.push({ id, name, modules: [...activeProf.modules] });
      store.state.activeProfileId = id;
      store.save(false);
      ui.toast("Perfil criado!");
    });
  };
  root.querySelectorAll("[data-pmod]").forEach(chk => {
    chk.onchange = () => {
      const mid = chk.dataset.pmod;
      if (chk.checked && !activeProf.modules.includes(mid)) activeProf.modules.push(mid);
      else if (!chk.checked) activeProf.modules = activeProf.modules.filter(x => x !== mid);
      store.save(false);
    };
  });

  root.querySelector("#btnCheckUpd").onclick = async () => {
    if (window.electronAPI?.checkUpdates) await window.electronAPI.checkUpdates();
    else ui.toast("Execute via Electron para consultar GitHub Releases.");
  };
  const btnInst = root.querySelector("#btnInstallUpd");
  if (btnInst) btnInst.onclick = () => window.electronAPI?.installUpdate?.();

  root.querySelector("#btnLoadDemo").onclick = () => { store.loadDemoPack(); ui.toast("Pacote de Demonstração carregado!"); };
  root.querySelector("#btnExportDb").onclick = async () => {
    const json = JSON.stringify(store.state, null, 2);
    if (window.electronAPI?.exportDB) {
      const res = await window.electronAPI.exportDB(json);
      if (res.ok) ui.toast("Backup salvo!");
    } else {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = "stageos_backup.json";
      a.click();
    }
  };
  root.querySelector("#btnImportDb").onclick = async () => {
    if (window.electronAPI?.importDB) {
      const res = await window.electronAPI.importDB();
      if (res.ok && store.replaceState(JSON.parse(res.content), true)) ui.toast("Banco de dados importado!");
    } else {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = ".json";
      inp.onchange = () => {
        const r = new FileReader();
        r.onload = () => { if (store.replaceState(JSON.parse(r.result), true)) ui.toast("Banco importado!"); };
        r.readAsText(inp.files[0]);
      };
      inp.click();
    }
  };
  root.querySelector("#btnResetDb").onclick = () => {
    ui.confirmModal("Zerar Aplicativo?", "Todos os projetos locais serão removidos e o app ficará zerado.", () => {
      store.resetAll();
      ui.toast("Aplicativo zerado!");
    });
  };
}
