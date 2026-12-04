# STAGE//OS v1.0.0

Aplicativo desktop colaborativo para gestão de eventos e projetos (Windows & macOS) com modo multiplayer em tempo real, chat IA multi-agente, CRM, financeiro, tarefas/Kanban, calendário, mural/mind map e integração CLI/MCP.

## Instalação Rápida (Windows)
1. Baixe o instalador `.exe` na aba [Releases](https://github.com/DyFuchs/stageOS/releases) **ou** clone o repositório e execute **`INSTALAR_E_ABRIR.bat`**.

## Desenvolvimento Local
```bash
npm install
npm start
```

## Publicação de Releases
Ao enviar uma tag `v*` (ex: `v1.0.0`), o workflow `.github/workflows/release.yml` compila automaticamente os instaladores de Windows (`.exe`) e macOS (`.dmg`) e publica na aba **Releases** com suporte a auto-update.
