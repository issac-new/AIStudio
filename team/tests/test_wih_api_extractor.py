"""wih-secret-hunter 静态接口候选提取守门（ARL-Next f05d14dc 的 api_extractor 移植）。

来源：增量调研报告 ``~/.hermes/shared/research/arl-next-delta-20261129/REPORT.md`` 可选项 S3（卡 t_07fd0511）；
上游 ``backend/app/services/wih/api_extractor.py``@f05d14dc 与 ``backend/test/test_wih_api_discovery.py``@f05d14dc
（用例按上游移植，断言对象改为本仓引擎的接口名）。只做纯函数、会话对象级断言与本机回环端到端：
不访问外网、不写宿主目录；端到端用例断言「候选接口一个都没被请求」。
"""
from __future__ import annotations

import http.server
import importlib.util
import json
import subprocess
import sys
import threading
from pathlib import Path
from types import ModuleType

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPTS = REPO / "team/skills/hack-team/wih-secret-hunter/scripts"
ENGINE = SCRIPTS / "wih_engine.py"
EXTRACTOR = SCRIPTS / "api_extractor.py"
RULES = SCRIPTS / "wih_rules.yml"
BASE = "https://app.example.test/portal/index.html"


def _load(name: str, path: Path) -> ModuleType:
    spec = importlib.util.spec_from_file_location(name, path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def api() -> ModuleType:
    return _load("wih_api_extractor_under_test", EXTRACTOR)


@pytest.fixture(scope="module")
def engine() -> ModuleType:
    return _load("wih_engine_api_under_test", ENGINE)


# ── 提取器：以下用例移植自上游 test_wih_api_discovery.py 的 ExtractionTests ──


def _extract(api: ModuleType, source: str, base=BASE):
    return api.extract_api_requests(source, base)


def test_fetch_methods_and_document_relative_paths(api):
    records = _extract(api, '''fetch("/api/users");
window.fetch("./orders", {method: "post", body: JSON.stringify({id: 1})});
globalThis.fetch("../health?full=1#section", {"method": "HEAD"});''')
    assert [(r["method"], r["path"], r["url"], r["line"]) for r in records] == [
        ("GET", "/api/users", "https://app.example.test/api/users", 1),
        ("POST", "./orders", "https://app.example.test/portal/orders", 2),
        ("HEAD", "../health?full=1#section", "https://app.example.test/health?full=1", 3),
    ]
    assert all(r["verified"] is False for r in records)


def test_axios_base_url_uses_concatenation_instead_of_urljoin(api):
    records = _extract(api, '''axios.get("/users", {baseURL: "https://api.example.test/v1"});
axios.post("users", {method: "DELETE"}, {baseURL: "https://api.example.test/v1/"});
axios.request({url: "/users", method: "patch", baseURL: "/v2"});
axios({url: "/users", method: "delete", baseURL: "https://api.example.test/v3"});
axios("/users", {baseURL: "https://api.example.test/v4", method: "options"});''')
    assert [(r["method"], r["url"]) for r in records] == [
        ("GET", "https://api.example.test/v1/users"),
        ("POST", "https://api.example.test/v1/users"),
        ("PATCH", "https://app.example.test/v2/users"),
        ("DELETE", "https://api.example.test/v3/users"),
        ("OPTIONS", "https://api.example.test/v4/users"),
    ]


def test_axios_method_alias_overrides_method_in_config(api):
    record = _extract(api, 'axios.get("/users", {method: "POST", baseURL: "/api"})')[0]
    assert record["method"] == "GET"


def test_uncertain_options_and_base_urls_preserve_literal_path(api):
    records = _extract(api, '''fetch("/fetch", runtimeOptions);
fetch("/spread", {...runtimeOptions});
axios.get("/global-defaults");
axios.get("/dynamic-base", {baseURL: runtimeBase});
axios.get("/opaque", runtimeConfig);
axios.get("https://api.example.test/absolute", {allowAbsoluteUrls: false, baseURL: "/proxy"});''')
    assert len(records) == 6
    assert [r["method"] for r in records[:2]] == ["UNKNOWN", "UNKNOWN"]
    assert all(r["url"] is None for r in records[2:])
    assert records[3]["path"] == "/dynamic-base"


def test_comments_strings_regex_and_arbitrary_fetch_methods_are_not_calls(api):
    source = r'''// fetch("/comment")
/* axios.get("/comment") */
const example = 'fetch("/quoted")';
const regex = /fetch\("fake"\)/g;
if (ok) /axios.get\("fake"\)/.test(text);
object.fetch("/custom"); object.axios.get("/custom");
object.window.fetch("/custom"); object?.fetch("/custom");
"window".fetch("/custom");
fetch("/real");'''
    assert [r["path"] for r in _extract(api, source)] == ["/real"]


def test_static_templates_and_escapes_without_evaluating_dynamic_expressions(api):
    quote = chr(96)
    source = "fetch(" + quote + "/static" + quote + ");"
    source += r'''fetch("\x2fapi\u002fusers"); fetch("https:\/\/api.example.test\/health");'''
    source += "fetch(" + quote + "/users/" + chr(36) + "{id}" + quote + ");"
    source += 'fetch("/users/" + id); fetch(variable);'
    source += "const x = " + quote + "text " + chr(36) + "{" + quote + "nested" + quote + "}" + quote + ";"
    source += 'fetch("/after");'
    assert [r["path"] for r in _extract(api, source)] == [
        "/static", "/api/users", "https://api.example.test/health", "/after"]


def test_division_does_not_swallow_subsequent_request_calls(api):
    source = r'''const value = total / 2; fetch("/after-division");
const next = compute() / 2; fetch("/after-call");
if (ready) /fetch\("fake"\)/.test(text); fetch("/after-regex");
const escaped = /[a\/b]/g; fetch("/after-class");
const value2 = count++ / 2; fetch("/after-increment");
const value3 = object.if(value) / 2; fetch("/after-member");'''
    assert [r["path"] for r in _extract(api, source)] == [
        "/after-division", "/after-call", "/after-regex", "/after-class",
        "/after-increment", "/after-member"]
    quote = chr(96)
    source = "const example=" + quote + "value " + chr(36) + "{total / 2}" + quote + ';fetch("/after-template");'
    assert [r["path"] for r in _extract(api, source)] == ["/after-template"]


def test_duplicate_config_keys_spreads_and_dynamic_urls_are_not_inferred(api):
    records = _extract(api, '''axios({url: "/first", url: "/last"});
axios({url: "/candidate", ...runtime});
axios.request({url: prefix + "/dynamic", method: "GET"});
fetch("/literal", {method: runtimeMethod});''')
    assert len(records) == 1
    assert records[0]["path"] == "/literal"
    assert records[0]["method"] == "UNKNOWN"


def test_valid_absolute_and_protocol_relative_urls_preserve_ports(api):
    records = _extract(api, '''fetch("https://api.example.test:8443/a?q=1");
axios.head("http://[2001:db8::1]:8080/status");
fetch("//api.example.test/status");''')
    assert [r["url"] for r in records] == [
        "https://api.example.test:8443/a?q=1", "http://[2001:db8::1]:8080/status",
        "https://api.example.test/status",
    ]


def test_missing_base_does_not_invent_an_origin(api):
    records = _extract(api, 'fetch("/relative"); fetch("//api.example.test/relative");', base=None)
    assert [r["url"] for r in records] == [None, None]
    assert records[0]["path"] == "/relative"


def test_invalid_or_non_http_urls_are_skipped(api):
    source = '''fetch("javascript:alert(1)"); fetch("data:text/plain,example");
fetch("http://[invalid]/x"); fetch("https://api.example.test:99999/x");
fetch("https://user:password@example.test/x"); fetch("/bad path"); fetch("/good");'''
    assert [r["path"] for r in _extract(api, source)] == ["/good"]


def test_duplicates_keep_distinct_http_methods(api):
    source = 'fetch("/same"); fetch("/same"); fetch("/same", {method:"POST"});'
    assert [r["method"] for r in _extract(api, source)] == ["GET", "POST"]


def test_limits_do_not_execute_large_or_incomplete_calls(api):
    source = ";".join('fetch("/api/{}")'.format(i) for i in range(250))
    assert len(api.extract_api_requests(source, BASE)) == api.MAX_API_REQUESTS
    assert len(api.extract_api_requests(source, BASE, limit=3)) == 3
    assert api.extract_api_requests(source, BASE, limit=0) == []
    assert _extract(api, 'fetch("/incomplete"') == []
    assert _extract(api, 'fetch("/large", {' + 'x:"value",' * 200 + '});') == []


def test_document_base_uses_first_href_and_rejects_non_http_bases(api):
    html = '<BASE href="/v1/?a=1&amp;b=2"><base href="https://wrong.example.test/">'
    assert api.document_base_url(html, BASE) == "https://app.example.test/v1/?a=1&b=2"
    assert api.document_base_url('<base href="data:text/plain,example">', BASE) is None
    assert api.document_base_url('<base target="_blank"><base href="/v2/">', BASE) == \
        "https://app.example.test/v2/"


def test_large_strings_and_malformed_regex_do_not_hide_the_next_statement(api):
    source = 'const large="' + "x" * 200000 + '";\n'
    source += "const malformed = /" + "[" * 200000 + ';\nfetch("/after");'
    assert [r["path"] for r in _extract(api, source)] == ["/after"]
    quote = chr(96)
    source = quote + chr(36) + "{" + " " * 200000 + "1}" + quote + '; fetch("/after-template");'
    assert [r["path"] for r in _extract(api, source)] == ["/after-template"]


def test_token_budget_and_overlong_endpoint_literals_are_bounded(api, monkeypatch):
    monkeypatch.setattr(api, "MAX_TOKENS", 20)
    assert _extract(api, "const x=1;" * 30 + 'fetch("/later");') == []
    monkeypatch.undo()
    assert _extract(api, 'fetch("/' + "x" * api.MAX_LITERAL_CHARS + '");') == []


# ── 引擎：以下用例移植自上游 HunterTests，假会话对候选接口的请求直接报错 ──


class _Response:
    status_code = 200
    headers = {"Content-Type": "text/html"}

    def __init__(self, text, url):
        self.text, self.url = text, url

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False

    def iter_content(self, **kwargs):
        yield self.text.encode("utf-8")


class _Session:
    def __init__(self, pages):
        self.pages, self.urls, self.closed = pages, [], False

    def get(self, url, **kwargs):
        self.urls.append(url)
        if url not in self.pages:
            raise AssertionError("候选接口不应被请求: " + url)
        return self.pages[url]

    def close(self):
        self.closed = True


def _rule_file(tmp_path: Path, enabled=True, extra: str = "") -> Path:
    path = tmp_path / "rules.yml"
    path.write_text("rules:\n  - id: domain\n    enabled: true\n  - id: path\n    enabled: true\n"
                    "  - id: api_endpoint\n    enabled: " + str(enabled).lower() + "\n" + extra,
                    encoding="utf-8")
    return path


def _scan(engine: ModuleType, hunter, html=None, code=None):
    html = html or '<script>fetch("/inline")</script><script src="https://cdn.example.test/app.js"></script>'
    code = code or 'fetch("./users"); axios.post("/users"); const domain="retained.example.com";'
    session = _Session({BASE: _Response(html, "https://app.example.test/redirected/index.html"),
                        "https://cdn.example.test/app.js": _Response(code, "https://cdn.example.test/app.js")})
    hunter._create_session = lambda: session
    records = hunter.run()
    assert session.urls == [BASE, "https://cdn.example.test/app.js"]
    assert session.closed
    return records


def _endpoints(records):
    return [r for r in records if r.recordType == "api_endpoint"]


def test_scan_uses_redirected_document_and_never_requests_candidates(engine, tmp_path):
    records = _scan(engine, engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path))))
    assert len(_endpoints(records)) == 3
    fetch = next(r for r in _endpoints(records) if r.api_request["path"] == "./users")
    assert fetch.api_request["url"] == "https://app.example.test/redirected/users"
    assert fetch.source == "https://cdn.example.test/app.js [script:line 1]"
    assert fetch.risk_level == "LOW"
    assert fetch.api_request["verified"] is False
    assert "GET https://app.example.test/redirected/users [path: ./users]" in fetch.content
    # 原有规则的结果照常保留
    assert any(r.recordType == "domain" and r.content == "retained.example.com" for r in records)
    assert any(r.recordType == "path" and r.content == "./users" for r in records)


def test_html_base_href_applies_to_inline_and_external_scripts(engine, tmp_path):
    records = _scan(engine, engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path))), html=(
        '<base href="https://backend.example.test/v1/"><script>fetch("./inline")</script>'
        '<script src="https://cdn.example.test/app.js"></script>'))
    urls = {r.api_request["url"] for r in _endpoints(records)}
    assert "https://backend.example.test/v1/inline" in urls
    assert "https://backend.example.test/v1/users" in urls


def test_rule_off_by_default_keeps_old_record_set(engine, tmp_path):
    hunter = engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path, enabled=False)))
    assert hunter.api_enabled is False
    records = _scan(engine, hunter)
    assert not _endpoints(records)
    assert any(r.recordType == "path" for r in records)
    assert all("api_request" not in r.to_dict() for r in records)
    # 随包规则文件默认不含该规则
    assert "api_endpoint" not in {r["id"] for r in engine.WihRuleEngine(str(RULES)).rules}
    assert engine.WihSecretHunter([BASE]).api_enabled is False


def test_same_path_with_different_methods_survives_dedup(engine, tmp_path):
    records = _scan(engine, engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path))),
                    code='fetch("/same"); fetch("/same", {method:"POST"});')
    endpoints = [r for r in _endpoints(records) if r.api_request["path"] == "/same"]
    assert {r.api_request["method"] for r in endpoints} == {"GET", "POST"}
    assert len({r.fnv_hash for r in endpoints}) == 2
    assert any(r.recordType == "path" and r.content == "/same" for r in records)


def test_unresolved_paths_on_different_sites_keep_distinct_hashes(engine, tmp_path):
    hunter = engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path)))
    other = "https://other.example.test/"
    hunter.sites = [BASE, other]
    html = '<script>axios.get("/same-unresolved-path");</script>'
    pages = {url: _Response(html, url) for url in hunter.sites}
    hunter._create_session = lambda: _Session(pages)
    endpoints = _endpoints(hunter.run())
    # 结果集按 (fnv_hash, site) 去重，接口候选的哈希必须带上站点归属
    assert {r.site for r in endpoints} == {BASE, other}
    assert len({r.fnv_hash for r in endpoints}) == 2
    assert all(r.api_request["url"] is None for r in endpoints)


def test_exclude_rules_apply_with_original_source_tags(engine, tmp_path):
    extra = ("exclude_rules:\n  - id: api_endpoint\n    content: /inline\n"
             "    source_tag: inline\n    enabled: true\n")
    records = _scan(engine, engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path, extra=extra))))
    # 排除只作用于内联来源：脚本里的两个候选仍在，断言不空成立
    assert len(_endpoints(records)) == 2
    assert not any(r.api_request["path"] == "/inline" for r in _endpoints(records))
    assert any(r.recordType == "path" and r.content == "/inline" for r in records)


def test_quota_and_extractor_failure_do_not_stop_legacy_rules(engine, tmp_path, monkeypatch):
    code = ";".join('fetch("/api/{}")'.format(i) for i in range(10)) + '; const domain="retained.example.com";'
    hunter = engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path)))
    monkeypatch.setattr(engine, "MAX_API_REQUESTS", 3)
    records = _scan(engine, hunter, code=code)
    assert len(_endpoints(records)) == 3
    assert any(r.content == "retained.example.com" for r in records)

    def boom(*args, **kwargs):
        raise ValueError("fixture parser failure")

    monkeypatch.setattr(engine, "extract_api_requests", boom)
    records = _scan(engine, hunter, code=code)
    assert not _endpoints(records)
    assert any(r.content == "retained.example.com" for r in records)
    assert any(r.recordType == "path" and r.content == "/api/9" for r in records)


def test_document_base_failure_keeps_scan_and_unresolved_candidates(engine, tmp_path, monkeypatch):
    def boom(*args, **kwargs):
        raise ValueError("fixture base failure")

    monkeypatch.setattr(engine, "document_base_url", boom)
    records = _scan(engine, engine.WihSecretHunter([BASE], rule_path=str(_rule_file(tmp_path))))
    assert any(r.content == "retained.example.com" for r in records)
    endpoints = _endpoints(records)
    assert len(endpoints) == 3
    assert all(r.api_request["url"] is None for r in endpoints)


def test_legacy_record_serialization_unchanged(engine):
    assert engine.WihRecord("domain", "api.example.test", "app.js", BASE, "123").to_dict() == {
        "record_type": "domain", "content": "api.example.test", "source": "app.js",
        "site": BASE, "fnv_hash": "123", "risk_level": "LOW"}
    # 不带请求明细的旧式 api_endpoint 记录沿用原有分级
    legacy = engine.WihRecord("api_endpoint", "/legacy", "old.js", BASE, "legacy")
    assert legacy.risk_level == "MEDIUM"
    assert "api_request" not in legacy.to_dict()


# ── 本机回环端到端：真实 CLI 进程，服务端记录收到的每一个请求路径 ──


def test_end_to_end_cli_extracts_candidates_without_requesting_them(tmp_path):
    page = (b'<!doctype html><html><body><script>fetch("/api/inline");</script>'
            b'<script src="/static/app.js"></script></body></html>')
    app_js = b'axios.post("/v1/users", {a: 1}); axios.get("/items", {baseURL: "/api-gw"}); fetch("./me");'
    requested = []

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            requested.append(self.path)
            if self.path == "/":
                self._reply(page, "text/html; charset=utf-8")
            elif self.path == "/static/app.js":
                self._reply(app_js, "application/javascript")
            else:
                self.send_response(404)
                self.end_headers()

        def _reply(self, body, content_type):
            self.send_response(200)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *args):
            pass

    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    except OSError as error:
        pytest.skip(f"回环端口不可用，端到端用例未执行：{error}")
    origin = f"http://127.0.0.1:{server.server_address[1]}"
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        rules = tmp_path / "rules.yml"
        rules.write_text("rules:\n  - id: api_endpoint\n    enabled: true\n", encoding="utf-8")
        out = tmp_path / "findings.json"
        run = subprocess.run(
            [sys.executable, str(ENGINE), "--sites", origin + "/", "--rule-file", str(rules),
             "--output", str(out)],
            capture_output=True, text=True, timeout=60)
        assert run.returncode == 0, run.stderr
        records = json.loads(out.read_text(encoding="utf-8"))["records"]
    finally:
        server.shutdown()
        server.server_close()
    endpoints = [r for r in records if r["record_type"] == "api_endpoint"]
    # axios 未写 baseURL 时不推断地址（全局默认值静态分析看不到），只保留原始路径
    assert {(r["api_request"]["method"], r["api_request"]["url"]) for r in endpoints} == {
        ("GET", origin + "/api/inline"), ("POST", None),
        ("GET", origin + "/api-gw/items"), ("GET", origin + "/me")}
    assert next(r for r in endpoints if r["api_request"]["method"] == "POST")["api_request"]["path"] == "/v1/users"
    assert all(r["risk_level"] == "LOW" and r["api_request"]["verified"] is False for r in endpoints)
    # 只请求了页面与脚本本身，候选接口一个都没碰
    assert sorted(requested) == ["/", "/static/app.js"]
