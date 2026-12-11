"""依赖声明守门：补丁 772 的严格输出合同靠 jsonschema 做真校验，部署面必须明确声明它。

背景（规格 docs/superpowers/specs/2026-12-11-agent-patch-tests-red-closeout）：上游没有把 jsonschema
声明为依赖；库缺席时上游 validate_output 把任何能解析的 JSON 都判合格。2026-12-11 用户裁决
「jsonschema 部署进宿主面」，team/requirements.txt 明确列出它。撤掉这行声明本测试即红。
"""
from pathlib import Path
import re

TEAM = Path(__file__).resolve().parents[1]


def _declared_requirements():
    lines = []
    for raw in (TEAM / "requirements.txt").read_text(encoding="utf-8").splitlines():
        line = raw.split("#", 1)[0].strip()
        if line:
            lines.append(line)
    return lines


def test_strict_output_validator_is_declared():
    names = {re.split(r"[\[<>=!~ ]", line, maxsplit=1)[0].lower() for line in _declared_requirements()}
    assert "jsonschema" in names, "team/requirements.txt 须声明 jsonschema（strict_output_schema 的校验库）"


def test_framework_line_is_kept():
    lines = _declared_requirements()
    assert any(line.startswith("hermes-agent[all]>=") for line in lines), lines
