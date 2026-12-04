#!/usr/bin/env node
/**
 * STAGE//OS CLI — Interface de linha de comando para humanos e agentes (ex: Hermes Agent)
 * Requer o app STAGE//OS aberto (API local em http://127.0.0.1:4789)
 */
const BASE = process.env.STAGEOS_API || "http://127.0.0.1:4789";
const [,, cmd, ...args] = process.argv;

function parseFlags(arr) {
  const out = { _: [] };
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].startsWith("--")) {
      const k = arr[i].slice(2);
      const next = arr[i + 1];
      if (next && !next.startsWith("--")) { out[k] = next; i++; }
      else out[k] = true;
    } else out._.push(arr[i]);
  }
  return out;
}

async function call(path, method = "GET", body = null) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined
  });
  return res.json();
}

async function main() {
  const f = parseFlags(args);
  if (!cmd || cmd === "help" || cmd === "--help") {
    console.log(`STAGE//OS CLI (API: ${BASE})
Comandos:
  health                                       Verifica se o app está aberto
  summary                                      Resumo executivo do projeto ativo
  tasks                                        Lista tarefas do projeto ativo
  add-task "<título>" [--prio Alta] [--owners "A,B"] [--tags "Som,Luz"] [--due 2026-12-20]
  complete-task <ID>                           Marca tarefa como concluída
  add-finance "<desc>" <valor> [--payer Nome]  Adiciona lançamento (+ entrada / - gasto)
  add-note "<título>" "<conteúdo>"             Cria uma nota/ata`);
    return;
  }

  if (cmd === "health") {
    console.log(JSON.stringify(await call("/health"), null, 2));
  } else if (cmd === "summary") {
    console.log(JSON.stringify(await call("/summary"), null, 2));
  } else if (cmd === "tasks") {
    console.log(JSON.stringify(await call("/action", "POST", { action: "list_tasks" }), null, 2));
  } else if (cmd === "add-task") {
    const title = f._[0] || f.title;
    const res = await call("/action", "POST", {
      action: "create_task",
      payload: {
        title,
        priority: f.prio || "Média",
        owners: f.owners ? f.owners.split(",").map(s => s.trim()) : [],
        tags: f.tags ? f.tags.split(",").map(s => s.trim()) : [],
        dueDate: f.due || "",
        notes: f.notes || ""
      }
    });
    console.log(JSON.stringify(res, null, 2));
  } else if (cmd === "complete-task") {
    console.log(JSON.stringify(await call("/action", "POST", { action: "complete_task", payload: { id: f._[0] } }), null, 2));
  } else if (cmd === "add-finance") {
    console.log(JSON.stringify(await call("/action", "POST", {
      action: "add_finance",
      payload: { desc: f._[0], amount: parseFloat(f._[1]), payer: f.payer || "Equipe" }
    }), null, 2));
  } else if (cmd === "add-note") {
    console.log(JSON.stringify(await call("/action", "POST", {
      action: "add_note",
      payload: { title: f._[0], content: f._[1] || "" }
    }), null, 2));
  } else {
    console.error("Comando desconhecido:", cmd);
    process.exit(1);
  }
}

main().catch(err => {
  console.error("Erro ao conectar ao STAGE//OS:", err.message);
  process.exit(1);
});
