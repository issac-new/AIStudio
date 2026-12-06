// B1 双树漂移根治：agent 运行时文件同步（manifest 驱动、幂等、默认 dry-run）＋宿主单载体补丁导出。
// 用法:
//   node scripts/deploy-agent-runtime.mjs [--apply] [--force] [--runtime <dir>]
//   node scripts/deploy-agent-runtime.mjs --export-host-patch [--write] [--out <path>] [--host-repo <dir>] [--specs <path>]
//
// 2026-12-03 方案 A 收口（宿主 SPECS 单载体，spec 2026-12-03-host-single-carrier-overlay-patch）：
//   宿主安装树 ~/.hermes/hermes-agent 由宿主管线（~/.hermes/patches/apply-source-patches.sh）
//   作为唯一权威维护。本脚本不再默认直写 ~/.hermes/hermes-agent（无论主检出还是 linked worktree，
//   缺省写入重定向至检出内 .runtime-deploy-shadow/，彻底杜绝 .bak.<epoch-ms> 覆盖波与双权威拉锯）。
//   向宿主发布 AIStudio agent 面改动：运行 `--export-host-patch --write` 生成并洁净室认证单枚
//   覆盖补丁，再执行 `bash ~/.hermes/patches/apply-source-patches.sh`。
//   应急直写宿主需显式设置 RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1（linked worktree 还需
//   RUNTIME_DEPLOY_ALLOW_WORKTREE=1）；测试/隔离目标用 --runtime <dir>、RUNTIME_DEPLOY_TARGET
//   或 RUNTIME_DEPLOY_MANIFEST。
// 2026-12-06 宿主认证镜像机制：安装树由宿主 patches/overlay.py 按认证镜像逐文件写入的宿主，--apply 一律拒绝，
//   不留绕过开关（应急放行、--runtime、RUNTIME_DEPLOY_TARGET 选中的目的地同样判）；只读盘点不受影响。
//   两条替代通道：--export-host-patch --write（发布 AIStudio 面改动）、宿主 SPECS 尾部登记（应急修复）。
// 2026-12-05 N38-21：导出开始前清扫系统临时目录里超过 24 小时的 aistudio-export-patch-* 旧目录
//   （导出中途被杀时 finally 不执行，工作目录会留在那里）。
//
// 状态化输出（P1 平台重写 Task 5）：kept/conflict 必须产出 partial 而非成功——
// 末行 `RESULT status=complete|partial|failed` 是机器可读状态面（inject 部署预检/
// 后置同步按退出码消费：0=complete、2=partial、1=failed）。
import { readFileSync, existsSync, copyFileSync, mkdirSync, lstatSync, readdirSync, unlinkSync, mkdtempSync, writeFileSync, rmSync, renameSync } from 'node:fs';
import { resolve, dirname, join, basename, sep } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { deriveAgentPatchTouchedFiles } from './platform/deploy/patch-touched.mjs';
import { routePatchTarget } from './platform/inject/planner.mjs';

// 路径解析（Z5）：worktree 检出（.claude/worktrees/<x>）与正常检出（ncwk/overlay）层级不同，
// 从脚本自身位置向上认 name=aistudio|hermes-overlay 的 package.json。
const findUp = (from, hit) => {
  for (let d = resolve(from); ; d = dirname(d)) {
    if (hit(d)) return d;
    if (dirname(d) === d) return null;
  }
};
const argValue = (flag) => {
  const i = process.argv.indexOf(flag);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : '';
};
function main() {
  const overlayRoot = findUp(import.meta.dirname, (d) => {
    try {
      const name = JSON.parse(readFileSync(resolve(d, 'package.json'), 'utf8')).name;
      return name === 'aistudio' || name === 'hermes-overlay';
    } catch { return false; }
  });
  if (!overlayRoot) {
    console.error(`[deploy-agent-runtime] fail-fast：从 ${import.meta.dirname} 向上找不到 name=aistudio|hermes-overlay 的 package.json，无法定 overlay 根`);
    return 1;
  }
  const ncwkRoot = findUp(overlayRoot, (d) => {
    try { return lstatSync(resolve(d, 'upstream')).isDirectory(); } catch { return false; }
  });

  // ── 宿主单载体补丁导出（--export-host-patch） ───────────────────────────────────
  // 纯读取 git 受控真源（patches/series + patches/*.patch + runtime-manifest.json + runtime/）
  // 与宿主仓 HEAD / SPECS，完全不依赖易变工作树 vendor/hermes-agent/ 的当前脏态。
  // 在隔离临时目录中完成：基线回放(H0) → AIStudio 覆盖层三方合入(C) → diff 导出 →
  // 洁净室全量正放 + 全量反查(reverse-check)认证；任一步失败即 fail-closed 退出 1，不落盘。
  if (process.argv.includes('--export-host-patch')) {
    const writeOut = process.argv.includes('--write');
    const hostRepo = resolve(argValue('--host-repo') || join(homedir(), '.hermes/hermes-agent'));
    const specsFile = resolve(argValue('--specs') || join(homedir(), '.hermes/patches/apply-source-patches.sh'));
    const patchesRoot = dirname(specsFile);
    const outPath = resolve(argValue('--out') || join(patchesRoot, 'rederived-20261203/hermes-aistudio-agent-overlay.patch'));
    const outBase = basename(outPath);

    const runGit = (cwd, args, opts = {}) => {
      const r = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
        cwd, encoding: opts.binary ? undefined : 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts,
      });
      if (!opts.allowFail && r.status !== 0) {
        throw new Error(`git ${args.join(' ')} failed (rc=${r.status}): ${String(r.stderr || r.stdout || '').trim().slice(0, 400)}`);
      }
      return r;
    };

    // 解析 apply-source-patches.sh 的 SPECS=() 活跃条目（停在导出目标自身之前）
    const parseActiveSpecs = (scriptPath) => {
      const lines = readFileSync(scriptPath, 'utf8').split('\n');
      const out = [];
      let inSpecs = false;
      for (const raw of lines) {
        const line = raw.trim();
        if (!inSpecs) {
          if (/^SPECS=\($/.test(line)) inSpecs = true;
          continue;
        }
        if (line === ')') break;
        if (!line || line.startsWith('#')) continue;
        const m = line.match(/^"([^"]+\.patch)"/);
        if (!m) continue;
        const rel = m[1];
        if (basename(rel) === outBase || rel.includes('hermes-aistudio-agent-overlay.patch')) break;
        out.push(rel);
      }
      return out;
    };

    // N38-21 根治（规格 2026-12-05-n38-round2-decisions 变更 5、D8）：导出中途被杀（Ctrl-C、超时）时
    // 下面的 finally 不执行，工作目录就留在系统临时目录（实测 7 个共约 12G）。每次导出开始前清掉
    // 同名且超过 24 小时的旧目录：导出只跑几分钟，超过一天的只可能是被杀后留下的；24 小时内的保留
    // （并行或刚被杀的导出）。名字不以前缀开头的一律不碰；清扫失败只告警，不阻断导出。
    const EXPORT_TMP_PREFIX = 'aistudio-export-patch-';
    const EXPORT_TMP_MAX_AGE_MS = 24 * 60 * 60 * 1000;
    const formatBytes = (n) => {
      const units = ['B', 'KB', 'MB', 'GB'];
      let i = 0;
      let v = n;
      while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
      return `${i === 0 ? v : v.toFixed(1)} ${units[i]}`;
    };
    // 删除前递归统计体量；不跟随符号链接；读不到的条目计入 unreadable，不猜数
    const measureDir = (dir) => {
      let bytes = 0, files = 0, unreadable = 0;
      const walk = (d) => {
        let ents;
        try { ents = readdirSync(d, { withFileTypes: true }); } catch { unreadable++; return; }
        for (const ent of ents) {
          const p = join(d, ent.name);
          if (ent.isDirectory()) { walk(p); continue; }
          files++;
          if (ent.isFile()) {
            try { bytes += lstatSync(p).size; } catch { unreadable++; }
          }
        }
      };
      walk(dir);
      return { bytes, files, unreadable };
    };
    // 三个条件同时满足才删：前缀匹配、是目录（lstat 判定，符号链接不算，不跟到别处删）、mtime 超过阈值
    const sweepStaleExportDirs = (tmpRoot = tmpdir()) => {
      const fail = (msg) => console.warn(`[export-host-patch] 清扫旧导出目录失败，继续导出：${msg}`);
      let names;
      try { names = readdirSync(tmpRoot); } catch (e) { fail(`${tmpRoot} — ${e.message}`); return; }
      const now = Date.now();
      const maxAgeHours = EXPORT_TMP_MAX_AGE_MS / 3_600_000;
      let swept = 0, failed = 0;
      for (const name of names.sort()) {
        if (!name.startsWith(EXPORT_TMP_PREFIX)) continue;
        const path = join(tmpRoot, name);
        try {
          const st = lstatSync(path);
          if (!st.isDirectory() || now - st.mtimeMs <= EXPORT_TMP_MAX_AGE_MS) continue;
          const { bytes, files, unreadable } = measureDir(path);
          rmSync(path, { recursive: true, force: true });
          swept++;
          const ageHours = ((now - st.mtimeMs) / 3_600_000).toFixed(1);
          console.log(`[export-host-patch] 清扫旧导出目录：删除 ${path}（${formatBytes(bytes)}，${files} 个文件，${ageHours} 小时未改动${unreadable ? `，${unreadable} 项读不到未计入` : ''}）`);
        } catch (e) {
          failed++;
          fail(`${path} — ${e.message}`);
        }
      }
      // 有旧目录没删掉时不报「没有」：那句话对留下的目录不属实
      if (swept === 0 && failed === 0) {
        console.log(`[export-host-patch] 清扫旧导出目录：${tmpRoot} 下没有超过 ${maxAgeHours} 小时的 ${EXPORT_TMP_PREFIX}* 目录`);
      }
    };
    try { sweepStaleExportDirs(); } catch (e) {
      // 单条目失败已在循环内兜住；这里兜清扫自身的意外错误，清扫永远不能拖垮导出
      console.warn(`[export-host-patch] 清扫旧导出目录失败，继续导出：${e.message}`);
    }

    const work = mkdtempSync(join(tmpdir(), EXPORT_TMP_PREFIX));
    try {
      const p0Dir = join(work, 'p0');
      const h0Dir = join(work, 'h0');
      const aiDir = join(work, 'ai');
      const vfDir = join(work, 'verify');
      for (const d of [p0Dir, h0Dir, aiDir, vfDir]) mkdirSync(d, { recursive: true });

      // 从宿主仓 HEAD 导出纯净上游基线（只读 git archive，不改宿主仓）
      const headSha = runGit(hostRepo, ['rev-parse', '--short=12', 'HEAD']).stdout.trim();
      const tarFile = join(work, 'upstream.tar');
      runGit(hostRepo, ['archive', '--output', tarFile, 'HEAD']);
      for (const d of [p0Dir, h0Dir, aiDir, vfDir]) {
        const untar = spawnSync('tar', ['-xf', tarFile, '-C', d], { encoding: 'utf8' });
        if (untar.status !== 0) throw new Error(`tar extract failed into ${d}: ${String(untar.stderr || '')}`);
        if (d !== p0Dir) {
          runGit(d, ['init', '-q']);
          runGit(d, ['config', 'core.hooksPath', '/dev/null']);
        }
        if (d === h0Dir) {
          runGit(d, ['config', 'user.email', 'export@local']);
          runGit(d, ['config', 'user.name', 'export']);
        }
      }
      console.log(`[export-host-patch] upstream HEAD=${headSha} (${hostRepo})`);

      // 1. 在 h0 上按序回放所有前序宿主 SPECS 补丁
      const baseSpecs = parseActiveSpecs(specsFile);
      for (const rel of baseSpecs) {
        const pp = resolve(patchesRoot, rel);
        runGit(h0Dir, ['apply', '--check', pp]);
        runGit(h0Dir, ['apply', pp]);
      }
      runGit(h0Dir, ['add', '-A']);
      runGit(h0Dir, ['commit', '-q', '-m', `H0 (${baseSpecs.length} host SPECS)`]);
      console.log(`[export-host-patch] H0 built: ${baseSpecs.length} base SPECS patches applied cleanly`);

      // 2. 在 ai 上从 git 受控 patches/series 回放全部 hermes-agent 补丁
      const aiPatchesDir = resolve(overlayRoot, 'patches');
      const seriesText = readFileSync(join(aiPatchesDir, 'series'), 'utf8');
      const seriesNames = seriesText.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
      let aiApplied = 0;
      for (const name of seriesNames) {
        const pp = join(aiPatchesDir, name);
        const txt = readFileSync(pp, 'utf8');
        if (routePatchTarget(txt) !== 'hermes-agent') continue;
        runGit(aiDir, ['apply', '--ignore-whitespace', pp]);
        aiApplied++;
      }
      console.log(`[export-host-patch] AIStudio agent series replayed: ${aiApplied} patches`);

      // 3. 拼合覆盖面（manifest.files 优先取 runtime/，其余补丁触碰面取 aiDir）
      const manifestObj = JSON.parse(readFileSync(resolve(overlayRoot, 'runtime-manifest.json'), 'utf8'));
      const rtRoot = resolve(overlayRoot, manifestObj.root.replace(/^overlay\//, ''));
      const deployMap = new Map();
      for (const f of manifestObj.files) {
        deployMap.set(f.dest, resolve(rtRoot, f.source));
      }
      const derived = deriveAgentPatchTouchedFiles(aiPatchesDir, seriesText);
      for (const f of derived.files) {
        if (!deployMap.has(f)) deployMap.set(f, resolve(aiDir, f));
      }

      const merged = [];
      let overlaid = 0;
      for (const [dest, src] of [...deployMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
        if (!existsSync(src)) throw new Error(`deploy source missing: ${dest} (${src})`);
        const dst = resolve(h0Dir, dest);
        const p0f = resolve(p0Dir, dest);
        const sBuf = readFileSync(src);
        if (existsSync(dst) && Buffer.compare(readFileSync(dst), sBuf) === 0) continue;
        if (existsSync(p0f) && existsSync(dst) && Buffer.compare(readFileSync(dst), readFileSync(p0f)) !== 0) {
          // H0 与 AIStudio 共同修改了同一跟踪文件：三方合并保留双方不重叠修改，冲突即中止
          const m = runGit(h0Dir, ['merge-file', '-p', dst, p0f, src], { allowFail: true, binary: true });
          if (m.status !== 0) {
            throw new Error(`3-way merge conflict on ${dest} (rc=${m.status}) — resolve manually before exporting`);
          }
          writeFileSync(dst, m.stdout);
          merged.push(dest);
        } else {
          mkdirSync(dirname(dst), { recursive: true });
          copyFileSync(src, dst);
          overlaid++;
        }
      }
      runGit(h0Dir, ['add', '-A']);
      // 上游 .gitignore（hermes-*/、examples/ 等规则）会挡住 add -A 对未跟踪新文件的收录，载体补丁静默丢件
      // （实测：hermes-skills/coding-delegate/ 两条 manifest 目标被 hermes-*/ 规则挡下，diff --cached 无此二件）。
      // 对 deployMap 全部目标逐条 -f 强制入暂存：只加本批部署目标、不扩成全树 -f；已入 H0 树的目标为 no-op 幂等。
      for (const dest of deployMap.keys()) {
        runGit(h0Dir, ['add', '-f', '--', dest]);
      }
      const numstat = runGit(h0Dir, ['diff', '--cached', '--numstat']).stdout.trim().split('\n').filter(Boolean);
      const patchBuf = runGit(h0Dir, ['diff', '--cached', '--no-ext-diff', '--full-index'], { binary: true }).stdout;
      const candidatePath = join(work, 'candidate.patch');
      writeFileSync(candidatePath, patchBuf);
      console.log(`[export-host-patch] diff H0->C: ${numstat.length} files (overlaid=${overlaid}, 3way-merged=${merged.length}: ${merged.join(', ') || 'none'}), ${patchBuf.length} bytes`);

      // 4. 洁净室双验证：全量正放 + 全量反向校验（保证 apply-source-patches.sh 幂等）
      const verifyList = [...baseSpecs.map((r) => ({ name: r, path: resolve(patchesRoot, r) })), { name: outBase, path: candidatePath }];
      for (const item of verifyList) {
        runGit(vfDir, ['apply', '--check', item.path]);
        runGit(vfDir, ['apply', item.path]);
      }
      for (const item of verifyList) {
        runGit(vfDir, ['apply', '--reverse', '--check', item.path]);
      }
      console.log(`[export-host-patch] clean-room certified: ${verifyList.length}/${verifyList.length} FORWARD + REVERSE OK`);

      if (writeOut) {
        mkdirSync(dirname(outPath), { recursive: true });
        const tmpOut = `${outPath}.tmp.${process.pid}`;
        writeFileSync(tmpOut, patchBuf);
        renameSync(tmpOut, outPath);
        console.log(`[export-host-patch] WROTE ${outPath}`);
      } else {
        console.log(`[export-host-patch] DRY-RUN (pass --write to write ${outPath})`);
      }
      console.log('RESULT status=complete');
      return 0;
    } catch (e) {
      console.error(`[export-host-patch] FAILED: ${e.message}`);
      console.log('RESULT status=failed');
      return 1;
    } finally {
      // 收尾删除失败不能盖掉导出结论：rmSync 偶发 ENOTEMPTY（2026-12-06 三次导出残留在
      // <work>/h0/.git/objects/info 空目录，成因未归因），不兜住时一次「RESULT status=failed」会变成
      // 未捕获异常堆栈，成功路径上则会在补丁已写出后以异常退出。带退避重试；仍失败只告警并留下路径。
      try {
        rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch (e) {
        console.warn(`[export-host-patch] 清理导出临时目录失败，可手动删除：${work} — ${e.message}`);
      }
    }
  }

  const apply = process.argv.includes('--apply');
  const force = process.argv.includes('--force');
  const runtimeArg = process.argv.indexOf('--runtime');
  // 清单路径：RUNTIME_DEPLOY_MANIFEST 覆盖（测试隔离/多 profile 面），缺省仓内正本
  const manifestFile = process.env.RUNTIME_DEPLOY_MANIFEST?.trim()
    || resolve(overlayRoot, 'runtime-manifest.json');
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  const srcCandidates = [...new Set([
    resolve(overlayRoot, manifest.root.replace(/^overlay\//, '')),
    ...(ncwkRoot ? [resolve(ncwkRoot, manifest.root)] : []),
  ])];
  const srcRoot = srcCandidates.find((p) => existsSync(p));
  if (!srcRoot) {
    console.error(`[deploy-agent-runtime] fail-fast：manifest.root=${manifest.root} 的源目录均不存在，已试：\n  ${srcCandidates.join('\n  ')}`);
    return 1;
  }
  const runtimeEnvTarget = process.env.RUNTIME_DEPLOY_TARGET?.trim();
  let dstRoot = runtimeEnvTarget || (runtimeArg > 0 ? process.argv[runtimeArg + 1] : join(homedir(), manifest.target.replace(/^~/, '').replace(/^\//, '')));

  // ── 宿主单载体写入隔离（2026-12-03 方案 A 收口；含 2026-11-12 worktree 隔离） ──
  // 宿主安装树 ~/.hermes/hermes-agent 由宿主管线（SPECS）作为唯一载体维护。
  // 未显式指定目标（--runtime / RUNTIME_DEPLOY_TARGET / RUNTIME_DEPLOY_MANIFEST）时：
  //   - 无论主检出还是 linked worktree，默认把写入重定向到检出内 `.runtime-deploy-shadow/`
  //     （不触碰共享宿主树，inject 预检与回放照常 complete）；
  //   - 应急直写宿主需显式设置 RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1；
  //   - linked worktree 额外仍需 RUNTIME_DEPLOY_ALLOW_WORKTREE=1。
  const _gitDirPair = (root) => {
    const out = (args) => {
      try {
        return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      } catch { return ''; }
    };
    const gd = out(['rev-parse', '--git-dir']);
    const gcd = out(['rev-parse', '--git-common-dir']);
    return { gd, gcd };
  };
  const _p = _gitDirPair(overlayRoot);
  // RUNTIME_DEPLOY_LINKED_WORKTREE=1|0 仅为测试注入面（CI 在普通克隆上跑，无法自然构造
  // linked worktree 判定）；生产路径不读该变量。
  const _linkedOverride = process.env.RUNTIME_DEPLOY_LINKED_WORKTREE;
  const linkedWorktree = _linkedOverride === '1' || _linkedOverride === '0'
    ? _linkedOverride === '1'
    : Boolean(_p.gd && _p.gcd && resolve(overlayRoot, _p.gd) !== resolve(overlayRoot, _p.gcd));
  const explicitTarget = Boolean(runtimeEnvTarget) || runtimeArg > 0
    // RUNTIME_DEPLOY_MANIFEST 是既有「测试隔离面」（清单自带 root/target），不叠加影子重定向。
    || Boolean(process.env.RUNTIME_DEPLOY_MANIFEST?.trim());
  const allowWorktreeEnv = process.env.RUNTIME_DEPLOY_ALLOW_WORKTREE === '1';
  const allowHostWriteOptIn = process.env.RUNTIME_DEPLOY_ALLOW_HOST_WRITE === '1';
  const allowHostWrite = linkedWorktree
    ? (allowWorktreeEnv && allowHostWriteOptIn)
    : allowHostWriteOptIn;
  const shadowMode = !explicitTarget && !allowHostWrite;
  if (shadowMode) {
    dstRoot = join(overlayRoot, '.runtime-deploy-shadow');
    if (linkedWorktree) {
      console.warn('[deploy-agent-runtime] linked worktree：宿主写入已重定向到检出内影子目录 .runtime-deploy-shadow（不触共享安装树）；发布到宿主请跑 --export-host-patch --write，应急直写需同时设 RUNTIME_DEPLOY_ALLOW_WORKTREE=1 与 RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1');
    } else {
      console.warn('[deploy-agent-runtime] 宿主单载体守卫：默认写入已重定向到检出内影子目录 .runtime-deploy-shadow（宿主 ~/.hermes/hermes-agent 由 SPECS 管线独占）；发布到宿主请跑 node scripts/deploy-agent-runtime.mjs --export-host-patch --write && bash ~/.hermes/patches/apply-source-patches.sh（应急直写设 RUNTIME_DEPLOY_ALLOW_HOST_WRITE=1）');
    }
  }
  const dstInsideCheckout = resolve(dstRoot) === resolve(overlayRoot) || resolve(dstRoot).startsWith(resolve(overlayRoot) + sep);
  if (process.argv.includes('--explain-worktree')) {
    console.log(JSON.stringify({ overlayRoot, dstRoot, linkedWorktree, shadowMode, dstInsideCheckout, runtimeArgExplicit: runtimeArg > 0, envTargetExplicit: Boolean(runtimeEnvTarget), allowHostWriteEnv: allowWorktreeEnv, allowHostWriteOptIn, hostWriteGuarded: !explicitTarget && !allowHostWrite }));
    return 0;
  }

  // ── 认证镜像宿主拒写（2026-12-06 宿主认证镜像机制） ──────────────────────────
  // 宿主安装树由 patches/overlay.py 按认证镜像逐文件写入之后，任何直写都是错的：写进去的文件 5 分钟内
  // 被看门狗还原并归档，期间启动的进程却会导入外来内容（2026-12-03 的 .bak.<epoch-ms> 覆盖波即此形态）。
  // 判据只看目的地，不看它由哪种方式选中（应急放行、--runtime、RUNTIME_DEPLOY_TARGET 一视同仁）：
  // 从目的地向上最多 3 级，某一级的同级 patches/ 里同时有 overlay.py 与 apply-source-patches.sh 即认证宿主。
  // 没有绕过开关；不带 --apply 的只读盘点不受影响。
  const CERTIFIED_MARKERS = ['overlay.py', 'apply-source-patches.sh'];
  const CERTIFIED_WALK_UP = 3;
  const certifiedHomeOf = (dst) => {
    for (let d = resolve(dst), i = 0; i < CERTIFIED_WALK_UP; i++, d = dirname(d)) {
      const patches = join(dirname(d), 'patches');
      if (CERTIFIED_MARKERS.every((m) => existsSync(join(patches, m)))) return dirname(d);
    }
    return null;
  };
  const certifiedHome = apply ? certifiedHomeOf(dstRoot) : null;
  if (certifiedHome) {
    console.error(`[deploy-agent-runtime] 拒绝直写认证镜像管理的安装树：${dstRoot}（归 ${join(certifiedHome, 'patches', 'overlay.py')} 管辖；本次目的地由${explicitTarget ? '显式目标' : '应急放行'}选定）`);
    console.error('  该树只由宿主管线按认证镜像写入：直写的文件 5 分钟内被看门狗还原并归档，期间启动的进程会导入外来内容。没有绕过开关，改走下面两条通道：');
    console.error(`  发布 AIStudio 面改动：node scripts/deploy-agent-runtime.mjs --export-host-patch --write，再在宿主执行 bash ${join(certifiedHome, 'patches', 'apply-source-patches.sh')}`);
    console.error(`  应急修复：在宿主把改动写成补丁，登记到 ${join(certifiedHome, 'patches', 'apply-source-patches.sh')} 末尾的 SPECS（说明见 ${join(certifiedHome, 'patches', 'OVERLAY.md')}）`);
    console.log('RESULT status=failed');
    return 1;
  }

  let same = 0, copied = 0, missing = 0, conflict = 0, kept = 0, copyErr = 0;
  const conflicts = [];            // 目标与源不同、按 --force 覆盖前先备份的清单（P6 可回滚+告警）
  const keptList = [];             // 目标与源不同、默认被保留的目标（需人工比对或回灌模板）
  const stamp = Date.now();        // 备份时间戳：一次运行共用一个（<name>.bak.<timestamp>）
  const KEEP_BACKUPS = 3;          // 同目标 .bak.<stamp> 备份保留份数（H8：只增不减会长期堆积）
  const pruneBackups = (target) => { // 超限删最旧；非数字后缀（人工留档）不动
    const prefix = `${basename(target)}.bak.`;
    const dir = dirname(target);
    const old = readdirSync(dir)
      .filter((n) => n.startsWith(prefix))
      .map((n) => ({ n, t: Number(n.slice(prefix.length)) }))
      .filter((b) => Number.isFinite(b.t))
      .sort((a, b) => a.t - b.t);
    for (const b of old.slice(0, Math.max(0, old.length - KEEP_BACKUPS))) {
      unlinkSync(join(dir, b.n));
      console.log(`  · 备份超 ${KEEP_BACKUPS} 份，删最旧 ${b.n}`);
    }
  };
  console.log(`[deploy-agent-runtime] ${apply ? 'APPLY' : 'DRY-RUN'}  ${manifest.root} → ${dstRoot}`);

  // 补丁触碰面派生（N-1 根治，spec 2026-11-06-runtime-patch-touched-deploy）：默认清单
  // 模式下把 series 里 agent 面补丁触碰的文件（源=vendor/hermes-agent 注入态）并入同步
  // ——manifest 只登记补丁新增文件，修改类接线（601/470 等）此前从未自动到达宿主。
  // 测试隔离面（RUNTIME_DEPLOY_MANIFEST 覆盖）不启用；manifest 可显式 agentPatchSync:false 关断。
  let patchTouchedEntries = [];
  const manifestDestSet = new Set(manifest.files.map((f) => f.dest));
  if (!process.env.RUNTIME_DEPLOY_MANIFEST && manifest.agentPatchSync !== false) {
    const patchesDir = resolve(overlayRoot, 'patches');
    const agentSrc = resolve(overlayRoot, 'vendor/hermes-agent');
    try {
      const derived = deriveAgentPatchTouchedFiles(patchesDir, readFileSync(join(patchesDir, 'series'), 'utf8'));
      patchTouchedEntries = [...derived.files]
        .filter((f) => !manifestDestSet.has(f))       // manifest 已登记的不重复（新增文件面以 manifest 为准）
        .map((f) => ({ source: join(agentSrc, f), dest: f, _touched: true }));
      console.log(`[deploy-agent-runtime] 补丁触碰面 ${derived.files.size} 文件（agent 补丁 ${derived.agentPatches} 枚；删除态 ${derived.deleted.size} 不同步）`);
    } catch (e) {
      console.warn(`[deploy-agent-runtime] 补丁触碰面派生失败（跳过，不阻断清单同步）：${e.message}`);
    }
  }

  let touchedMissing = 0;        // 触碰面源缺失（本检出未注入等）：跳过并报告，不算 failed
  let touchedConverge = 0;       // 触碰面差异待收口（apply 备份覆盖可自动解决）：不触发 partial
  // 降级哨兵（N-1 安全语义）：源树非完整注入态（触碰面有源缺失，如未注入的 worktree/
  // CI 检出独立跑 --apply）时，收口方向=pristine 覆盖宿主接线=降级事故——跳过整个触碰面
  // 并大声警示。inject 链路内（先注入后部署）源恒为完整注入态，缺失数 0，不受影响。
  let touchedEntries = patchTouchedEntries;
  if (apply && patchTouchedEntries.length > 0) {
    const absent = patchTouchedEntries.filter((e) => !existsSync(e.source)).length;
    if (absent > 0) {
      console.warn(`[deploy-agent-runtime] ⚠ 源树非完整注入态（触碰面 ${absent}/${patchTouchedEntries.length} 源缺失）——跳过触碰面同步（防 pristine 降级宿主接线）；完整链路=npm run inject`);
      touchedEntries = [];
    }
  }
  for (const f of [...manifest.files, ...touchedEntries]) {
    const s = typeof f.source === 'string' && f.source.startsWith('/')
      ? f.source                                        // 触碰面条目携带绝对源（vendor 注入态）
      : join(srcRoot, f.source);
    const d = join(dstRoot, f.dest);
    if (!existsSync(s)) {
      if (f._touched) { touchedMissing++; continue; }   // 无注入态真值可同步（如未注入检出）——跳过不计 missing
      console.log(`  ! 源缺失: ${f.source}`); missing++; continue;
    }
    const sContent = readFileSync(s);
    if (existsSync(d)) {
      const dContent = readFileSync(d);
      if (Buffer.compare(sContent, dContent) === 0) { same++; continue; }
      if (f._touched || shadowMode) {
        // 触碰面或检出内影子目录差异：按源自动收口，不走真实宿主树的 kept 保留语义
        // （防影子目录旧副本让 inject 预检常态性 partial 死锁）。
        touchedConverge++;
        if (!apply) { if (!shadowMode) conflicts.push(`${f.dest}.bak.${stamp}`); continue; }
      } else {
        // 目标已存在且内容不同：安装树可能带着比模板更新的本地修复——
        // 默认保留目标（kept），只有 --force 才备份后覆盖（conflict）。
        conflict++;
        if (!force) {
          kept++;
          keptList.push(f.dest);
          continue;
        }
        conflicts.push(`${f.dest}.bak.${stamp}`);
      }
    }
    if (apply) {
      try {
        mkdirSync(dirname(d), { recursive: true });
        if (existsSync(d) && !shadowMode) {
          copyFileSync(d, `${d}.bak.${stamp}`);   // 先备份旧文件再覆盖，可回滚
          pruneBackups(d);                        // 同目标备份只留最近 KEEP_BACKUPS 份（H8）
        }
        copyFileSync(s, d);
        copied++; console.log(`  ✓ 同步 ${f.dest}${f._touched ? '（补丁触碰面收口）' : ''}`);
      } catch (e) {
        // 复制/备份失败=failed（不吞）：运行时同步失败不得报告成功
        copyErr++; console.log(`  ✗ 同步失败 ${f.dest}: ${e.message}`);
      }
    } else {
      copied++; console.log(`  ~ 待同步 ${f.dest}`);
    }
  }
  // 部署后导入冒烟（2026-11-20 宿主 48 文件错配事故根治；2026-12-03 加固命令表悬空探针）
  const SMOKE_PY = `
import gateway.run as gr
c = getattr(gr, 'GatewayRunner', None)
names = getattr(c, '_PLAIN_COMMANDS', None) if c else None
if names:
    aliases = getattr(c, '_COMMAND_HANDLER_ALIASES', {})
    miss = [n for n in names if not hasattr(c, aliases.get(n, '_handle_' + n.replace('-', '_') + '_command'))]
    assert not miss, 'dangling gateway commands: ' + ','.join(miss)
    print('command table resolves:', len(names))
else:
    print('command table probe not applicable (attrs absent)')
  `;
  let smokeFailed = false;
  if (apply && !process.env.RUNTIME_DEPLOY_SKIP_IMPORT_SMOKE) {
    const smokePy = join(dstRoot, '.venv', 'bin', 'python');
    const smokeEntry = join(dstRoot, 'gateway', 'run.py');
    if (existsSync(smokePy) && existsSync(smokeEntry)) {
      const smoke = spawnSync(smokePy, ['-c', SMOKE_PY], {
        cwd: dstRoot, encoding: 'utf8', timeout: 120000,
      });
      if (smoke.status === 0) {
        console.log('  ✓ import smoke: gateway.run imports + command table resolves');
      } else {
        smokeFailed = true;
        const detail = `${smoke.stderr || smoke.stdout || ''}`.trim()
          .split('\n').slice(-3).join(' | ').slice(0, 400);
        console.log(`  ✗ import smoke failed: ${detail}`);
        console.log(`    宿主运行时导入失败（补丁面可能与宿主版本不配套）。回滚：${dstRoot} 下 *.bak.${stamp}`);
      }
    }
  }
  if (keptList.length > 0) {
    console.log(`  ! 目标与模板不同 ${keptList.length} 个，已保留目标未覆盖（模板可能落后于宿主；需以模板覆盖请加 --force）：`);
    for (const k of keptList) console.log(`      ${k}`);
  }
  if (conflicts.length > 0) {
    console.log(`  ! 目标文件与源不同 ${conflicts.length} 个，${apply ? '旧文件已备份' : '--apply 时旧文件将备份'}为 .bak.${stamp}：`);
    for (const c of conflicts) console.log(`      ${c}`);
  }
  const touchedSeg = touchedEntries.length > 0
    ? `＋补丁触碰 ${touchedEntries.length}`
    : (patchTouchedEntries.length > 0 ? '（触碰面已跳过）' : '');
  const touchedMissSeg = touchedMissing > 0 ? `（触碰面跳过 ${touchedMissing}）` : '';
  console.log(`[deploy-agent-runtime] 清单 ${manifest.files.length}${touchedSeg} ｜ 相同 ${same} ｜ ${apply ? '已同步' : '待同步'} ${copied} ｜ 源缺失 ${missing}${touchedMissSeg} ｜ 保留目标 ${kept} ｜ 差异 ${conflict} ｜ 触碰待收口 ${touchedConverge} ｜ 同步失败 ${copyErr}`);
  if (kept > 0) console.log('提示：保留的差异文件需人工比对；若宿主侧是更新修复，应回灌 runtime/ 模板后重跑。');
  if (copied > 0 && apply && !shadowMode) console.log('提示：运行时已更新，需重启各 profile gateway 生效。');
  // 状态面（P1）：kept/conflict → partial（exit 2）；missing/复制失败 → failed（exit 1）；
  // 只有全同或无冲突同步成功才是 complete（exit 0）。末行 RESULT 供 inject 预检/后置消费。
  const deployFailed = missing > 0 || copyErr > 0 || smokeFailed;
  const deployPartial = kept > 0 || conflict > 0;
  const deployStatus = deployFailed ? 'failed' : deployPartial ? 'partial' : 'complete';
  console.log(`RESULT status=${deployStatus}`);
  return deployFailed ? 1 : deployPartial ? 2 : 0;
}

// 退出码只经 exitCode 交还，不用 process.exit()：process.exit() 会在事件循环里立即终止进程，
// Node v24.22.1 高负载下约 2% 的进程卡在退出路径等 V8 后台编译线程（2026-12-04 实测 900 次 17 次；
// 自然退出 600 次 0 次）。本脚本全是同步调用，main 返回后没有挂起的句柄，进程自行结束。
// 用同步调用起本脚本的两处（scripts/inject.mjs、deploy-agent-runtime 守门测试）因此不再需要 --single-threaded。
process.exitCode = main();
