# Windows Offline Installation Guide / Windows 离线安装指南

> **Environment**: Windows 10 x64, offline, **pip + npm access only**
> **No bash/WSL/Git Bash required** — all scripts are pure PowerShell (.ps1) or batch (.bat)

> **Install-route correction (2026-12-06)**: PyPI's public `hermes-agent` caps at
> **0.19.0** (checked via pypi.org/pypi/hermes-agent/json), so `pip install
> hermes-agent[all]` cannot install the ≥0.22.4 baseline this package requires.
> The framework must come from the hermes-agent **source tree**: clone
> `https://github.com/NousResearch/hermes-agent.git`, `git checkout v0.23.6`,
> then `pip install -e ".[all]"`. The pip steps below then cover the dependency
> face only (`requirements.txt` / `requirements-tools.txt`); with the source-tree
> install in place, `pip install -r requirements.txt` resolves against the
> already-installed hermes-agent 0.23.6 and does not fall back to PyPI.

## Overview / 概述

This package deploys the SwarmTeam multi-agent system on a Windows machine using only `pip` and `npm`. All patch scripts are PowerShell — no bash, WSL, or Git Bash needed.

**Package size**: ~5 MB (framework installed separately — from the hermes-agent source tree since 2026-12-06; PyPI caps at 0.19.0, see the correction note above)

---

## Quick Start / 快速开始

### Method 1: Double-click (Easiest)

1. Extract `SwarmTeam-offline.zip` to any folder (e.g. `C:\SwarmTeam`)
2. **Double-click `install-windows.bat`**
3. Follow on-screen prompts

### Method 2: PowerShell

```powershell
# Extract and run
Expand-Archive SwarmTeam-offline.zip C:\SwarmTeam
cd C:\SwarmTeam
powershell -ExecutionPolicy Bypass -File install-windows.ps1
```

### Method 3: Command Prompt

```cmd
cd C:\SwarmTeam
install-windows.bat
```

---

## What the Installer Does / 安装步骤

The installer runs 7 steps automatically:

| Step | Action | Source |
|------|--------|--------|
| 1 | Check Python 3.11+ / pip / git | System check |
| 2 | `pip install hermes-agent[all]` | **pip** (internet) — ⚠ 2026-12-06: this step only works against the source tree (`pip install -e ".[all]"`); PyPI caps at 0.19.0, see the correction note above |
| 3 | `hermes setup` (init `~/.hermes/`) | Local |
| 4 | Install 全部 profile via `hermes profile install`（离线包快照曾为 36；本仓当前 27） | Local (bundled) |
| 5 | Copy 44 skill packages to `~/.hermes/skills/` | Local (bundled) |
| 6 | Copy protocols + plugins + patches | Local (bundled) |
| 7 | Init workspace repo + apply patches | Local |

**Framework** (200MB) comes from pip; **customizations** (5MB) are bundled.

---

## Post-Install / 安装后

### 1. Configure API Keys

```powershell
notepad %USERPROFILE%\.hermes\.env
```

**Minimal config** (local model via Ollama):
```env
OLLAMA_BASE_URL=http://localhost:11434/v1
```

**With API access**:
```env
DAMOXING_API_KEY=your-key
DAMOXING_BASE_URL=https://your-endpoint
DAMOXING_API_MODE=openai
```

### 2. Verify

```powershell
hermes profile list
hermes -p orchestrator chat -q "Hello"
```

### 3. (Optional) Apply TUI Patches

```powershell
powershell -ExecutionPolicy Bypass -File %USERPROFILE%\.hermes\patches\apply-tui-patches.ps1
```

### 4. (Optional) Install TUI Dependencies

```powershell
cd %USERPROFILE%\.hermes\hermes-agent\ui-tui
copy %USERPROFILE%\.hermes\patches\..\..\ui-tui-package.json package.json
npm install
```

---

## Patch Scripts / 补丁脚本

All patches are **PowerShell** (.ps1), not bash:

| Script | Purpose |
|--------|---------|
| `apply-kanban-worktree-default.ps1` | workspace_kind defaults to "worktree" (persistent) |
| `apply-acp-client-codex-fix.ps1` | ACP Codex CLI compatibility |
| `apply-tui-patches.ps1` | TUI cc-switch status bar widget |
| `post-update-hook.ps1` | Re-apply all patches after `hermes update` |

**Auto-protection**: After upgrading hermes-agent (re-run `pip install -e ".[all]"` from the updated source tree — PyPI has no ≥0.22 release, see the correction note above), run:
```powershell
powershell -ExecutionPolicy Bypass -File %USERPROFILE%\.hermes\patches\post-update-hook.ps1
```

---

## Troubleshooting / 故障排查

| Problem | Solution |
|---------|----------|
| `pip install fails` | Framework: install from the source tree (`pip install -e ".[all]"` after `git checkout v0.23.6`) — PyPI caps at 0.19.0, a mirror will not have the ≥0.22 releases either. Dependency files: use mirror `pip install -i https://your-mirror/simple -r requirements.txt` |
| `hermes not found` | Add to PATH: `%APPDATA%\Python\Scripts` or `%LOCALAPPDATA%\Programs\Python\Python311\Scripts` |
| `ExecutionPolicy denied` | Use `-ExecutionPolicy Bypass` flag, or run `Set-ExecutionPolicy RemoteSigned -Scope CurrentUser` |
| `git not found` | Workspace repo + TUI patches skipped; core functionality still works |
| `profile install fails` | Ensure running from the extracted folder with `profiles/` subdirectory |
| Patches don't apply | Run `post-update-hook.ps1` manually after any hermes update |

---

## Package Structure / 包结构

```
SwarmTeam/
├── install-windows.bat        ← Double-click to install
├── install-windows.ps1        ← PowerShell installer (7 steps)
├── requirements.txt           ← pip dependencies
├── ui-tui-package.json        ← npm dependencies (optional TUI)
├── WINDOWS-OFFLINE-INSTALL.md ← This file
├── profiles/                  profiles + _shared protocols (6-layer)（快照 36；本仓当前 27）
│   ├── _shared/               ontology, gates, ACP rules
│   └── orchestrator/plugins/  5 plugins
├── skills/                    44 skill packages (700+ SKILL.md)
├── patches/                   PowerShell patch scripts (.ps1)
│   ├── apply-kanban-worktree-default.ps1
│   ├── apply-acp-client-codex-fix.ps1
│   ├── apply-tui-patches.ps1
│   └── post-update-hook.ps1
└── shared/                    profiles.yaml + generate-configs.py
```
