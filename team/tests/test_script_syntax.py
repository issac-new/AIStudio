"""team/ 下随包分发的脚本必须能被解释器读进来（2026-12-05 立规）。

来源：挂账 N38 余量清偿批把宿主的 ontology-cq-regression.py 带进仓时，四处行内改写被做成了
整行替换，第 70 行留下语法错误；此前的 team 测试面没有任何一条会把这个文件读进解释器，
68 例全过，错误是在收尾的全量语法扫描里才抓到的。
约束：.py 用 compile() 读入（不执行、不落 pyc），.sh 过 bash -n。本身不是完整模块的模板片段、
上游第三方技能自带的存量错误脚本登记在 KNOWN；登记项必须仍然存在且仍然读不进来，
上游修好或条目被删时本测试会红，提示把条目从 KNOWN 里去掉（只许减）。"""
from __future__ import annotations

from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import subprocess
import warnings

TEAM = Path(__file__).resolve().parents[2] / "team"
SKIP_DIRS = {"__pycache__", "node_modules", ".git"}
# 扫描面下限：少于此数说明路径或过滤写错了（第一版把 team 目录指到了不存在的 team/team，
# 两条扫描测试空跑通过，是第三条测试把它拦下来的）
MIN_PYTHON_FILES = 1000
MIN_SHELL_FILES = 80

# 相对 team/ 的路径 → 为什么读不进来（每条都要能对上 一个挂账编号或一句来源）
KNOWN = {
    "skills/devops/public-repo-release-orch/templates/msg-callback.py": "模板片段（return 写在函数体外是模板本身的形态），不是完整模块",
    "skills/cybersecurity-defense/building-vulnerability-dashboard-with-defectdojo/scripts/process.py": "上游第三方技能自带的脚本，存量错误：DD_URL 先用后声明全局（挂账 N38-14）",
}


def _read(path: Path) -> None:
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", SyntaxWarning)
        compile(path.read_bytes(), str(path), "exec")


def _read_chunk(paths: list[str]) -> list[str]:
    bad = []
    for text in paths:
        try:
            _read(Path(text))
        except SyntaxError as error:
            bad.append(f"{Path(text).relative_to(TEAM)}：{error.msg}（第 {error.lineno} 行）")
    return bad


def _python_files() -> list[Path]:
    known = {str(TEAM / rel) for rel in KNOWN}
    return sorted(
        path for path in TEAM.rglob("*.py")
        if not SKIP_DIRS & set(path.parts) and str(path) not in known
    )


def test_every_python_file_compiles() -> None:
    files = [str(path) for path in _python_files()]
    assert len(files) >= MIN_PYTHON_FILES, f"只扫到 {len(files)} 个 .py，扫描面不对"
    workers = min(8, max(1, len(files)))
    chunks = [files[index::workers] for index in range(workers)]
    with ProcessPoolExecutor(max_workers=workers) as pool:
        failures = [line for chunk in pool.map(_read_chunk, chunks) for line in chunk]
    assert failures == [], "\n".join(failures)


def test_every_shell_file_passes_bash_n() -> None:
    failures = []
    shells = [path for path in sorted(TEAM.rglob("*.sh")) if not SKIP_DIRS & set(path.parts)]
    assert len(shells) >= MIN_SHELL_FILES, f"只扫到 {len(shells)} 个 .sh，扫描面不对"
    for path in shells:
        result = subprocess.run(["bash", "-n", str(path)], capture_output=True, text=True)
        if result.returncode != 0:
            last = (result.stderr or "").strip().splitlines()[-1:] or [f"退出码 {result.returncode}"]
            failures.append(f"{path.relative_to(TEAM)}：{last[0]}")
    assert failures == [], "\n".join(failures)


def test_known_entries_still_exist_and_still_do_not_compile() -> None:
    for rel in KNOWN:
        path = TEAM / rel
        assert path.is_file(), f"KNOWN 里的 {rel} 已不存在，把这一条从 KNOWN 删掉"
        try:
            _read(path)
        except SyntaxError:
            continue
        raise AssertionError(f"KNOWN 里的 {rel} 现在能读进来了，把这一条从 KNOWN 删掉")
