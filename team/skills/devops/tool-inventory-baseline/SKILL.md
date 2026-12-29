---
name: tool-inventory-baseline
description: "Use when auditing installed CLI tools or package drift."
version: 1.0.0
metadata:
  hermes:
    unattended: ok
    tags: [tools, inventory, brew, npm, entropy, baseline]
    related_skills: [skill-board-scoping, harness-entropy-management, hermes-disk-slimming, macos-security-tool-install]
---

# Tool Inventory Baseline

The machine's CLI toolset is **curated by team workflow**, same philosophy as
skill-board-scoping: a tool earns its install by serving the agent cluster
(orchestrator/hack/worker/[已移除]/ops), not by being generally useful.
Backup snapshots live at `~/.hermes/tool-prune-backup-20260805/`
(`*.before.txt` / `*.after.txt` for brew/npm/pipx/uv/conda).

## When to Use

- After `brew install` sprees or agent-CLI experiments accumulate
- Quarterly entropy scan alongside skill-board-scoping
- Before adding a new tool — check it isn't already covered below

## Canonical Toolset (2026-08-05, post-prune)

### brew leaves (135) — rebaselined 2026-12-06 (was 123 on 11-09, 101 on 08-11, 73 on 08-05)

+12 since 11-09 = hack recon/AD + ops/cloud tooling increments (exact
delta snapshot: `~/.hermes/tool-prune-backup-20261206/`). Earlier +22 since
08-11 = 工具链 (icarus-verilog verilator yosys wabt sbt kotlin gradle
xcodegen) + hack 扩充 (amass apktool katana sleuthkit subfinder syft wireshark
tesseract recon-ng rizin 等) + 基础件 (ffmpeg prometheus librdkafka ollama whisper.cpp)。
快照: ~/.hermes/tool-prune-backup-20261109/。gemini-cli 2026-11-02 被重装、
2026-11-09 按禁装政策再次卸载（无 SOUL/脚本消费者）。
2026-12-06: watchdog 脚本 TOOL_EXPECTED 同步到 135（11-09 的 skill 重定基线
当时漏改脚本，101 一直生效到本日）。

| Team | Tools |
|------|-------|
| **hack (offensive)** | ffuf gobuster hashcat hydra john masscan nikto nuclei sqlmap sslscan testssl binwalk lynis yara radare2 |
| **hack (supply-chain/audit)** | gitleaks grype trivy osv-scanner semgrep shellcheck dependency-check kics |
| **worker-dev** | gh git git-lfs jq ripgrep fzf grep findutils coreutils gnu-getopt pandoc poppler graphviz shellcheck |
| **worker-build** | gcc make cmake automake ccache ninja bison byacc binutils |
| **ops/k8s** | helm (kubectl from Docker Desktop) |
| **lang runtimes** | go rust rustup python@3.11 openjdk@11 pipx pnpm yarn |
| **system/net** | wget tmux zsh bash-completion coreutils unzip trash zeromq portaudio icu4c@76 pcre libxslt highs llama.cpp |

### npm global (25) — rebaselined 2026-09-02

`@openai/codex` `@openai/codex-security` `@anthropic-ai/claude-code`
`@zed-industries/claude-code-acp` `@deepseek-ai/dsh` `@deepseek-harness-tui/dsh-tui`
`@fission-ai/openspec` `@alibaba-group/open-code-review` `@tencent-qqmail/agently-cli`(QQ mail)
`@playwright/cli` `claude-mem`(Claude Code plugin, usage 2263) `cnpm`(npmmirror)
`echarts` `harness-monitor` `hermes-web-ui` `kanban` `npm` `corepack`
`pptxgenjs` `promptfoo` `ruflo` `gitnexus` `gitlab-ci-local` `sharp`

### pipx (22) — rebaselined 2026-12-06 (was 10)

基线 10 个 hack-team 工具不变；+12 = hack recon/AD（bloodhound netexec mitm6
dnsrecon dirsearch dirhunt droopescan paramspider wafw00f zizmor）+ 实用件
git-filter-repo、tccli（腾讯云 CLI）。

`arjun bandit certipy-ad commix cupp impacket pip-audit shodan volatility3 whatweb`

### uv tools (6) — rebaselined 2026-12-06 (was 3)

`browser-act-cli` `skill-seekers` + 新增 `bilibili-cli` `cisco-ai-mcp-scanner`
`velox-mcp-audit` `graphifyy`。hindsight-api-slim 现装在 `~/.hermes/uv-tools`
(UV_TOOLS_DIR)，不出现在默认 `uv tool list`。
⚠ graphifyy 在下方 Pruned 名单（2026-11-09 前后已卸载过一次），现又以 uv tool
身份回归 — 疑似重装，处置（再卸载或转正）待 owner 裁决，2026-12-06 仅登记。

### conda envs (3)

`base` `clawailab` `py312`(6.1GB, agentscope/appworld experiments)

## Pruned (do NOT reinstall without a consumer)

- **Competing agent CLIs**: gemini-cli, ironclaw, zeroclaw, summarize, rtk,
  agy, nanobot, specify-cli, it2, graphifyy, flowise, n8n, continuedev,
  codegraph, agentscope-studio, iflow-cli, comet, synsci/*, deepseek-tui,
  agency-orchestrator, oh-my-claude-sisyphus, tmux-ide
  (claude-mem 移出本名单 2026-09-02：Claude Code 官方插件 usage 2263，有真实消费者，已入 npm 基线)
- **Duplicate runtimes**: node@22/24/25/26 (node v26 lives in ~/.local/bin),
  python@3.10 (py312 conda + python@3.11 brew cover), scala×2, llvm@16, maven
- **Desktop toys**: mpv, autojump, himalaya, cliclick, git-gui
- **Global npm libs** (never CLIs): cheerio, dayjs, dotenv, reflect-metadata,
  react*, @babel/*, tyarn, yarn(dup)
  (cnpm 移出本名单 2026-08-28：用户主动重装走 npmmirror registry，已入 npm 基线)
- **conda experiments**: kotaemon, dbgpt_env, dra, py310, xinference

Rationale: hermes is the agent runtime; competing CLIs split context and
credentials. Duplicate runtimes cost disk (node@22 alone ~500MB) with zero
consumers (`brew uses` = none).

## Verification

```bash
# drift check — compare against canonical counts (2026-12-06)
echo "brew leaves: $(brew leaves | wc -l)"        # expect ~135
echo "npm global: $(npm ls -g --depth=0 | tail -n +2 | wc -l)"  # expect ~25
echo "pipx: $(pipx list --short | wc -l)"         # expect 22
echo "uv tools: $(uv tool list | grep -c '^[a-z]')" # expect 6
echo "conda envs: $(conda env list | grep -c envs/)" # expect 3

# orphan check — a leaf with no dependents AND no SOUL reference is a prune candidate
for t in $(brew leaves); do
  refs=$(grep -rl "\b$t\b" /Users/YOURNAME/.hermes/profiles/*/SOUL.md 2>/dev/null | wc -l)
  deps=$(brew uses --installed $t 2>/dev/null | wc -l)
  [ "$refs" = "0" ] && [ "$deps" = "0" ] && echo "ORPHAN: $t"
done
```

## Pitfalls

1. **Check `brew uses --installed <t>` before uninstalling** — leaves with no
   dependents AND no SOUL.md reference are safe; the script above automates it.
2. **Global npm libraries are not CLIs** — `npm i -g cheerio/react/dotenv`
   does nothing useful; libraries belong in project package.json.
3. **Backup before any prune round**: snapshot `brew leaves`, `npm ls -g`,
   `pipx list`, `uv tool list`, `conda env list` into a timestamped dir.
4. **node/python version proliferation is the #1 silent disk drain** — keep
   exactly ONE active node and ONE active python per purpose; prune the rest.
5. **Competing agent CLIs are credential risks** — each holds its own API keys
   in its own config dir; fewer agent runtimes = smaller secret surface.

## Related Skills

- **skill-board-scoping** — same philosophy applied to skill symlinks
- **harness-entropy-management** — quarterly cron target for the verification script
- **macos-security-tool-install** — the hack-team tool install reference (58+ tools)
- **hermes-disk-slimming** — broader disk reclamation beyond tools
