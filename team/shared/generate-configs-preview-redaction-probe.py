#!/usr/bin/env python3
"""generate-configs.py 预览模式保密的验收探针（机制存在 ≠ 生效）。

用法:
  python3 generate-configs-preview-redaction-probe.py [generate-configs.py 路径]

在临时 home 里跑生成器（不碰真实 profiles），用哨兵值当密钥，逐项断言：
  1. --dry-run：.env 的值与 config.yaml 密钥项的值都不进 stdout；普通项（model、command、${VAR} 引用）照常可见
  2. 写入模式不受影响：落盘的 .env / config.yaml 里密钥原值完好；随后 --diff 只报变量名——
     改动的普通变量只出名、相邻未改的密码行与被改的密码行都不出值
  3. --diff：config.yaml 里将被删除的密钥行只显示 <withheld>，同一差异里普通行的增删照常显示
  4. redact_line / env_names_diff / env_withheld 判定：密钥词键名与长得像密钥的值隐去，
     max_tokens、tokenizer、${VAR} 引用不隐去
把旧版生成器路径传进来时第 1–4 项必须全败——证明本探针能测出"预览泄露"（变异探针）。
"""
import contextlib
import importlib.util
import io
import shutil
import sys
import tempfile
from pathlib import Path

import yaml

PW = "SENTINEL_PW_aB3dE6fH9jK"
OLD_PW = "SENTINEL_OLDER_PW_mNvBcXzAsD"
KEY = "SENTINEL_KEY_zYxWvUtSrQ"
COMMON = "SENTINEL_COMMON_qWeRtYuIoP"
MCP = "SENTINEL_MCP_hGfDsaQwEr"
LEGACY = "SENTINEL_LEGACY_0pOiUyTrEw"
SENTINELS = (PW, OLD_PW, KEY, COMMON, MCP, LEGACY)
PROFILES_YAML = f"""profiles:
  p1:
    model: m
    plugins:
    - alpha
    env_extra:
      P1_PASSWORD: '{PW}'
      P1_API_KEY: '{KEY}'
      P1_HOME_ROOM: '!room-one:matrix.test'
shared_config: {{}}
"""
EXISTING = {
    "model": "old-m",
    "zz_legacy_provider": {"api_key": LEGACY, "base_url": "http://legacy.invalid"},
    "plugins": {"disabled": [], "enabled": ["alpha"]},
    "mcp_servers": {"keep-me": {"command": "x", "env": {"API_TOKEN": MCP, "PLAIN": "visible-plain"}}},
    "_config_version": 7,
}
COMMON_ENV = {"COMMON_TOKEN": COMMON, "PLAIN_SETTING": "hello-plain"}


def load(gen_path):
    gen_path = str(gen_path)
    if not gen_path.endswith(".py"):  # 备份件无 .py 后缀时 spec 为 None：复制成 .py 再加载
        tmp = Path(tempfile.mkdtemp(prefix="gen-redact-src-")) / "generate-configs.py"
        shutil.copy(gen_path, tmp)
        gen_path = str(tmp)
    spec = importlib.util.spec_from_file_location("gen_under_probe", gen_path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def prepare(mod, home, with_files):
    shared, profiles = home / "shared", home / "profiles"
    (profiles / "p1").mkdir(parents=True, exist_ok=True)
    shared.mkdir(parents=True, exist_ok=True)
    (shared / "profiles.yaml").write_text(PROFILES_YAML)
    if with_files:
        (profiles / "p1" / "config.yaml").write_text(yaml.safe_dump(EXISTING, sort_keys=False))
    mod.HERMES_HOME, mod.SHARED_DIR, mod.PROFILES_DIR = home, shared, profiles
    mod.load_env_common = lambda path: dict(COMMON_ENV)
    return profiles / "p1"


def invoke(mod, argv):
    out = io.StringIO()
    code = 0
    with contextlib.redirect_stdout(out):
        sys.argv = ["generate-configs.py", *argv]
        try:
            mod.main()
        except SystemExit as exc:
            code = exc.code or 0
    return code, out.getvalue()


def leaked(text):
    return [s for s in SENTINELS if s in text]


def main():
    gen_path = sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).with_name("generate-configs.py"))
    results = []

    def check(name, ok, detail=""):
        results.append(bool(ok))
        print(f"  [{'PASS' if ok else 'FAIL'}] {name}{(' — ' + detail) if detail and not ok else ''}")

    mod = load(gen_path)
    withheld = getattr(mod, "WITHHELD", "<withheld>")
    root = Path(tempfile.mkdtemp(prefix="gen-redact-probe-"))
    try:
        # 1 dry-run 不出值
        home = root / "s1"; home.mkdir()
        pdir = prepare(mod, home, with_files=True)
        code, out = invoke(mod, ["--dry-run", "--profile", "p1"])
        check("1 --dry-run：.env 的值与 config.yaml 密钥项的值都不进 stdout，普通项可见",
              code == 0 and not leaked(out) and f"P1_PASSWORD={withheld}" in out
              and f"COMMON_TOKEN={withheld}" in out and f"API_TOKEN: {withheld}" in out
              and "model: m" in out and "command: x" in out and "PLAIN: visible-plain" in out,
              f"code={code} leaked={len(leaked(out))}")
        check("1b --dry-run 不写文件", not (pdir / ".env").exists())

        # 2 写入不受影响 + .env 差异只报变量名
        home = root / "s2"; home.mkdir()
        pdir = prepare(mod, home, with_files=True)
        code, out = invoke(mod, ["--profile", "p1"])
        env_disk = (pdir / ".env").read_text() if (pdir / ".env").exists() else ""
        cfg_disk = (pdir / "config.yaml").read_text()
        check("2a 写入模式：落盘文件里密钥原值完好、stdout 不出值",
              code == 0 and PW in env_disk and KEY in env_disk and COMMON in env_disk and MCP in cfg_disk
              and not leaked(out), f"code={code} leaked={len(leaked(out))} env_ok={PW in env_disk} cfg_ok={MCP in cfg_disk}")
        (pdir / ".env").write_text(env_disk.replace("P1_HOME_ROOM=!room-one:matrix.test", "P1_HOME_ROOM=!room-old:matrix.test")
                                   .replace(f"P1_PASSWORD={PW}", f"P1_PASSWORD={OLD_PW}"))
        code, out = invoke(mod, ["--diff", "--profile", "p1"])
        check("2b --diff：.env 只报变量名——改动的普通变量、相邻未改的密码、被改的密码都不出值",
              code == 0 and not leaked(out) and "~ P1_HOME_ROOM" in out and "~ P1_PASSWORD" in out
              and "room-old" not in out and "room-one" not in out and "P1_API_KEY" not in out,
              f"code={code} leaked={len(leaked(out))} has_room={ '~ P1_HOME_ROOM' in out} has_pw={ '~ P1_PASSWORD' in out}")

        # 3 config.yaml 差异：被删的密钥行只显示 withheld，普通行的增删照常
        home = root / "s3"; home.mkdir()
        pdir = prepare(mod, home, with_files=True)
        code, out = invoke(mod, ["--diff", "--profile", "p1"])
        check("3 --diff：config.yaml 被删的密钥行只显示 withheld，普通行的增删照常显示",
              code == 0 and not leaked(out) and f"api_key: {withheld}" in out
              and "base_url: http://legacy.invalid" in out and "-model: old-m" in out and "+model: m" in out,
              f"code={code} leaked={len(leaked(out))}")

        # 4 判定函数
        try:
            r = mod.redact_line
            unit_ok = (
                r("  api_key: abc") == f"  api_key: {withheld}"
                and r("access_token: xyz") == f"access_token: {withheld}"
                and r("- password: hunter2") == f"- password: {withheld}"
                and r("note: sk-abcdefghijklmnopqrstuvwxyz0123") == f"note: {withheld}"
                and r("authorization: Bearer eyJabcdefghijklmnopqrs.tuvwxyzabcdefghij") == f"authorization: {withheld}"
                and r("  max_tokens: 4096") == "  max_tokens: 4096"
                and r("tokenizer_mode: on") == "tokenizer_mode: on"
                and r("  api_key: ${X_API_KEY}") == "  api_key: ${X_API_KEY}"
                and r('  api_key: "${X_API_KEY}"') == '  api_key: "${X_API_KEY}"'
                and r("endpoint: https://a.invalid/v1") == "endpoint: https://a.invalid/v1"
                and mod.env_names_diff("A=1\nB=2\n", "A=9\nB=2\nC=3\n") == ["  ~ A", "  + C"]
                and mod.env_names_diff("A=1\n", "B=1\n") == ["  + B", "  - A"]
                and mod.env_withheld("# note\nA=1\n\n") == f"#\nA={withheld}\n"
            )
        except AttributeError:
            unit_ok = False
        check("4 redact_line / env_names_diff / env_withheld 判定", unit_ok)
    finally:
        shutil.rmtree(root, ignore_errors=True)
    print(f"generator={gen_path}")
    print(f"RESULT {sum(results)}/{len(results)} passed")
    return 0 if all(results) else 1


if __name__ == "__main__":
    sys.exit(main())
