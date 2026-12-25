"""团队包里每个档位的 config.yaml 都显式把主动建议定时任务写成关。

上游 hermes-agent v1.1.0 起 `cron.proactive` 未设即开：智能体听到行程、截止日、要盯的价格会主动
建议定时任务（批准后才保存）。团队档位不跟这条默认，全部写成关；要给某个档位开，在
`profiles.yaml` 该档位的 `cron` 声明里开（生成器负责落进 config.yaml，见 test_generate_configs_guards）。
这里守的是包内现成的配置文件：重新生成之外的任何来路（回灌、手改）把它弄丢，这条会红。
判定口径与上游 `cron/suggestions.py::suggestion_policy` 相同。
"""
from __future__ import annotations

from pathlib import Path

import yaml

PROFILES = Path(__file__).resolve().parents[1] / "profiles"
# _shared 是各档位共用底的副本，不是档位本身
NON_PROFILE_DIRS = {"_shared"}
OFF = {"off", "false", "0", "no"}


def _profile_configs() -> list[Path]:
    return sorted(p for p in PROFILES.glob("*/config.yaml") if p.parent.name not in NON_PROFILE_DIRS)


def _is_off(value) -> bool:
    if value is None:
        return False
    return str(value).strip().lower() in OFF


def test_every_profile_config_turns_proactive_off():
    files = _profile_configs()
    assert files, "团队包里找不到档位配置文件"
    not_off = []
    for path in files:
        cron = yaml.safe_load(path.read_text(encoding="utf-8")).get("cron")
        value = cron.get("proactive") if isinstance(cron, dict) else None
        if not _is_off(value):
            not_off.append(path.parent.name)
    assert not_off == [], f"这些档位的配置没有把 cron.proactive 写成关：{not_off}"
