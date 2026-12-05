#!/usr/bin/env python3
"""generate-configs.py 插件停用守门的验收探针（机制存在 ≠ 生效）。

用法:
  python3 generate-configs-plugin-guard-probe.py [generate-configs.py 路径]

在临时 home 里跑生成器（不碰真实 profiles），逐项断言：
  1. 现有 plugins.enabled 有 profiles.yaml 未声明的插件、未带 --allow-plugin-drop → 拒绝写入、退出码 1、文件逐字节不变
  2. 同上但带 --allow-plugin-drop → 写入，未声明插件被移除
  3. 无停用项，但现有配置带 plugins.auto_apply / plugins.disabled / PRESERVE_KEYS 段 → 写入后全部保留
  4. --diff 遇到停用项 → 只告警不写入（退出码 0、文件不变）
把旧版生成器路径传进来时第 1 项必须失败——证明本探针能测出"守门缺失"（变异探针）。
"""
import contextlib
import importlib.util
import io
import shutil
import sys
import tempfile
from pathlib import Path

import yaml

PROFILES_YAML = """profiles:
  p1:
    model: m
    plugins:
    - alpha
shared_config: {}
"""
EXISTING = {
    "model": "m",
    "plugins": {"disabled": [], "enabled": ["alpha", "ghost"]},
    "mcp_servers": {"keep-me": {"command": "x"}},
    "_config_version": 7,
}


def load(gen_path):
    gen_path = str(gen_path)
    if not gen_path.endswith(".py"):  # 备份件无 .py 后缀时 spec 为 None：复制成 .py 再加载
        tmp = Path(tempfile.mkdtemp(prefix="gen-guard-src-")) / "generate-configs.py"
        shutil.copy(gen_path, tmp)
        gen_path = str(tmp)
    spec = importlib.util.spec_from_file_location("gen_under_probe", gen_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def run(mod, home, argv):
    shared = home / "shared"
    profiles = home / "profiles"
    (profiles / "p1").mkdir(parents=True, exist_ok=True)
    shared.mkdir(parents=True, exist_ok=True)
    (shared / "profiles.yaml").write_text(PROFILES_YAML)
    (profiles / "p1" / "config.yaml").write_text(yaml.safe_dump(EXISTING, sort_keys=False))
    mod.HERMES_HOME, mod.SHARED_DIR, mod.PROFILES_DIR = home, shared, profiles
    mod.load_env_common = lambda path: {"DUMMY": "1"}
    before = {f.name: f.read_bytes() for f in (profiles / "p1").iterdir()}
    out = io.StringIO()
    code = 0
    with contextlib.redirect_stdout(out):
        sys.argv = ["generate-configs.py", *argv]
        try:
            mod.main()
        except SystemExit as exc:
            code = exc.code or 0
    after = {f.name: f.read_bytes() for f in (profiles / "p1").iterdir()}
    return code, out.getvalue(), before, after


def main():
    gen_path = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).with_name("generate-configs.py"))
    results = []

    def check(name, ok, detail=""):
        results.append(ok)
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}{(' — ' + detail) if detail and not ok else ''}")

    mod = load(gen_path)
    root = Path(tempfile.mkdtemp(prefix="gen-guard-probe-"))
    try:
        # 1
        home = root / "s1"; home.mkdir()
        code, out, before, after = run(mod, home, ["--profile", "p1"])
        check("1 未声明插件 + 无豁免旗标 → 拒绝写入", code == 1 and before == after and "拒绝写入" in out,
              f"code={code} changed={before != after}")
        # 2
        home = root / "s2"; home.mkdir()
        code, out, before, after = run(mod, home, ["--profile", "p1", "--allow-plugin-drop"])
        cfg = yaml.safe_load(after["config.yaml"]) if "config.yaml" in after else {}
        check("2 带 --allow-plugin-drop → 写入且移除未声明插件",
              code == 0 and cfg.get("plugins", {}).get("enabled") == ["alpha"], f"code={code} plugins={cfg.get('plugins')}")
        # 3
        home = root / "s3"; home.mkdir()
        (home / "profiles" / "p1").mkdir(parents=True)
        existing = dict(EXISTING, plugins={"disabled": ["beta"], "enabled": ["alpha"], "auto_apply": True})
        (home / "shared").mkdir()
        (home / "shared" / "profiles.yaml").write_text(PROFILES_YAML)
        (home / "profiles" / "p1" / "config.yaml").write_text(yaml.safe_dump(existing, sort_keys=False))
        mod.HERMES_HOME, mod.SHARED_DIR, mod.PROFILES_DIR = home, home / "shared", home / "profiles"
        mod.load_env_common = lambda path: {"DUMMY": "1"}
        out = io.StringIO(); code = 0
        with contextlib.redirect_stdout(out):
            sys.argv = ["generate-configs.py", "--profile", "p1"]
            try:
                mod.main()
            except SystemExit as exc:
                code = exc.code or 0
        cfg = yaml.safe_load((home / "profiles" / "p1" / "config.yaml").read_text())
        check("3 无停用项 → auto_apply / disabled / PRESERVE_KEYS 段保留",
              code == 0 and cfg.get("plugins") == {"disabled": ["beta"], "enabled": ["alpha"], "auto_apply": True}
              and cfg.get("mcp_servers") == {"keep-me": {"command": "x"}} and cfg.get("_config_version") == 7,
              f"code={code} plugins={cfg.get('plugins')} mcp={cfg.get('mcp_servers')}")
        # 4
        home = root / "s4"; home.mkdir()
        code, out, before, after = run(mod, home, ["--profile", "p1", "--diff"])
        check("4 --diff 遇停用项 → 只告警不写入", code == 0 and before == after and "写入将停用插件" in out,
              f"code={code} changed={before != after}")
    finally:
        shutil.rmtree(root, ignore_errors=True)
    print(f"generator={gen_path}")
    print(f"RESULT {sum(results)}/{len(results)} passed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
