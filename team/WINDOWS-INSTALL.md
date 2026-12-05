# Windows Installation Guide / Windows 安装指南

This guide walks you through importing the SwarmTeam multi-agent profiles on a **Windows** machine using Hermes Agent's native `profile install` command.

## Prerequisites / 前提条件

### 1. Install Hermes Agent

Open **PowerShell** (as Administrator) and run:

```powershell
# Install Hermes Agent
irm https://hermes-agent.nousresearch.com/install.ps1 | iex
hermes setup
```

> **Install-route note (2026-12-06)**: do NOT fall back to `pip install hermes-agent` —
> PyPI's public `hermes-agent` caps at **0.19.0**, below the ≥0.22.4 baseline this
> package requires. If the installer URL fails, install from the hermes-agent source
> tree instead: `git clone https://github.com/NousResearch/hermes-agent.git`,
> `git checkout v0.23.6`, then `pip install -e ".[all]"`, and run `hermes setup` after.

Verify installation:
```powershell
hermes --version
hermes doctor
```

### 2. Install Git

```powershell
winget install Git.Git
```

Or download from https://git-scm.com/download/win

### 3. Create the workspace directory

```powershell
# Hermes worktree workspaces need a git repo as the base
mkdir $env:USERPROFILE\hermes-docker-sandbox\workspace
cd $env:USERPROFILE\hermes-docker-sandbox\workspace
git init
git add -A
git commit -m "init"
```

---

## Installation / 安装

### Option A: Batch Install (All 27 Profiles) — Recommended

```powershell
# Clone the repo
cd $env:TEMP
git clone --depth 1 https://github.com/issac-new/SwarmTeam.git
cd SwarmTeam

# Run the PowerShell installer (pure PowerShell, no bash needed)
powershell -ExecutionPolicy Bypass -File install-windows.ps1
# Or double-click: install-windows.bat
```

### Option B: Install Individual Profiles

```powershell
# Clone the repo
cd $env:TEMP
git clone --depth 1 https://github.com/issac-new/SwarmTeam.git

# Install one profile at a time using Hermes native import:
hermes profile install $env:TEMP\SwarmTeam\profiles\worker-coder --alias -y
hermes profile install $env:TEMP\SwarmTeam\profiles\orchestrator --alias -y
hermes profile install $env:TEMP\SwarmTeam\profiles\worker-researcher --alias -y
# ... repeat for each profile you want
```

### Option C: Install a Single Team

```powershell
# Install only the aiteam team (5 profiles)
Get-ChildItem "$env:TEMP\SwarmTeam\profiles\aiteam-*" -Directory | ForEach-Object {
    hermes profile install $_.FullName --alias -y
}

# Install only the pay team (3 profiles)
Get-ChildItem "$env:TEMP\SwarmTeam\profiles\pay-*" -Directory | ForEach-Object {
    hermes profile install $_.FullName --alias -y
}
```

---

## Post-Install Setup / 安装后配置

### 1. Set API Keys

```powershell
# Edit the global .env file
notepad $env:USERPROFILE\.hermes\.env
```

Add your API keys (see `shared/profiles.yaml` for the full list):

```env
# Required — primary LLM
DAMOXING_API_KEY=your-damoxing-key
DAMOXING_BASE_URL=https://your-api-endpoint
DAMOXING_API_MODE=openai

# Optional — fallback models
DEEPSEEK_API_KEY=your-deepseek-key

# Optional — Hindsight memory embeddings
SILICONFLOW_API_KEY=your-siliconflow-key

# Optional — ACP Claude Code
ANTHROPIC_AUTH_TOKEN=your-anthropic-token
ANTHROPIC_BASE_URL=https://your-proxy-endpoint

# Optional — Matrix messaging
MATRIX_SERVER=https://matrix.org
MATRIX_ACCESS_TOKEN=your-matrix-token

# Optional — WeChat
WEIXIN_TOKEN=your-weixin-token
WEIXIN_ACCOUNT_ID=your-account-id
```

### 2. Verify Installation

```powershell
# List all installed profiles
hermes profile list

# Check a specific profile
hermes profile info worker-coder

# Start the TUI with a profile
hermes -p orchestrator
```

### 3. Apply Source Patches (Optional but Recommended)

The `patches/` directory contains infrastructure patches that customize Hermes behavior:

```powershell
# These patches fix ACP Codex integration, TUI widgets, and workspace defaults
# They need Git Bash to run:
cd $env:USERPROFILE\.hermes

# Apply ACP Codex fix (enables Codex CLI as coding backend)
bash patches/apply-acp-client-codex-fix.sh

# Apply kanban worktree-default (all tasks use persistent git workspaces)
bash patches/apply-kanban-worktree-default.sh

# Apply TUI patches (cc-switch status bar widget)
bash patches/apply-tui-patches.sh
```

### 4. Set Up the Workspace Git Repo

All kanban tasks use `workspace_kind="worktree"` — they create git branches under your workspace repo:

```powershell
# Initialize the worktree base repo (if not done in prerequisites)
cd $env:USERPROFILE\hermes-docker-sandbox\workspace
git init
echo "*.pyc" > .gitignore
echo "__pycache__/" >> .gitignore
git add -A
git commit -m "init: base repo for kanban worktree workspaces"
```

---

## Updating Profiles / 更新 Profile

When the repo is updated, pull new versions:

```powershell
# Update a single profile (preserves your .env, memories, sessions)
hermes profile update worker-coder

# Update all profiles
hermes profile update orchestrator
hermes profile update worker-coder
# ... etc
```

---

## Troubleshooting / 故障排查

| Problem | Solution |
|---------|----------|
| `hermes: command not found` | Restart PowerShell after install, or add `%USERPROFILE%\.local\bin` to PATH |
| `git clone fails` | Check internet connection; or download ZIP from https://github.com/issac-new/SwarmTeam |
| `profile install: no distribution.yaml` | Make sure you're pointing at `profiles/<name>/`, not the repo root |
| `bash: command not found` | Install Git for Windows (includes Git Bash), or use WSL |
| `ACP Claude Code not working` | Run `patches/apply-acp-client-codex-fix.sh` after install |
| Models not responding | Check API keys in `~/.hermes/.env`; verify with `hermes doctor` |

---

## Profile Roster（本仓 27 profiles / 8 teams；41/10 为 2026-10 公开分发包历史口径）

| Team | Profiles | Purpose |
|------|----------|---------|
| **swarm** (4) | orchestrator, worker-coder, worker-researcher, worker-tester | Software engineering |
| **product** (2) | product-manager, product-researcher | Product management |
| **ops** (4) | ops-sre, ops-incident-commander, ops-devops, ops-eval | DevOps & SRE |
| **platform** (2) | platform-skill-miner, platform-ontology-curator | Self-improving system |
| **aiteam** (5) | aiteam-architecture, aiteam-multimodal, aiteam-embodied, aiteam-training, aiteam-scout | AI research domain |
| **pay** (3) | pay-infra, pay-clearing, pay-fintech | Payment & clearing domain |
| **data** (3) | data-infra, data-arch, data-flink | Realtime data stack (Flink/Paimon/MinIO) |
| **[已移除]** (11，历史口径，已退役，不计入本仓 27) | [已移除]/physics/pdk/toolchain/backend/dv/ipcore/packtest/ams/ai/rev | [已移除] / IC design automation |
| **hack** (4) | hack-recon/auditor/exploit/forensics | Authorized security testing |

> 三个领域网关（aiteam-、pay-、data-orchestrator）已于 2026-11-18 并入顶层 `orchestrator`，目录已删。
> [已移除] family-team profiles are excluded from this public distribution for family-privacy reasons.

See `README.md` for detailed capabilities of each profile.
