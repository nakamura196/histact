"""
histact.py — ノートブック（Google Colab、GakuNin RDM の Jupyter など）から HistAct に作業を記録する。

Python の標準ライブラリだけで動く 1 ファイル。pip で入れるものはない。

    !wget -q https://histact.ldas.jp/histact.py      # Colab のセルで（または手でアップロード）
    import histact

    # project = histact.create_project("碑文ネットワークの分析")   # 新しく作るとき（RDM に非公開で作る）
    run = histact.start("zzexample", "碑文データからネットワーク図を作る")
    run.used("架空の碑文データセット inscriptions.csv")       # HistAct に登録済みの記録（名前か IRI）
    run.params(seed=42, layout="spring")                     # 同じ図を描き直すのに要る条件
    ...分析のコード...
    plt.savefig("network.png")
    run.figure("network.png", "碑文に見える人的関係のネットワーク図")
    run.finish(script="build_network.ipynb",
               url="https://colab.research.google.com/drive/...")   # ノートブックの URL（任意）

finish() で次の記録ができる（すべて PROV-O と schema.org の語。docs/api/README.md「ノートブックから記録する」）:
  - 作業（既定は「情報の取り出し」）: 使ったデータ・スクリプト、実行環境、条件、できた図、日付
  - スクリプト: 実行したコードの版（ハッシュ）、言語と使ったライブラリの版、実行環境、URL
  - 図: 画像は GakuNin RDM に保存して添付（RDM のトークンがあるとき）
  - 実行環境（Google Colab など）: ソフトウェアとして。同じ名前の記録があれば使い回す

鍵の渡し方（コードに書かない。Colab なら左の「鍵」マークのシークレットに入れる。ふつうは RDM_TOKEN だけ）:
  RDM_TOKEN        GakuNin RDM の個人用アクセストークン（RDM の「設定」→「個人用アクセストークン」、
                   書き込みの権限を付ける）。これ 1 つで足りる。権限はその場で RDM に確かめる
  HISTACT_API_KEY  （任意）HistAct の API キー。RDM のトークンを使わないとき。この場合、書き込めるのは
                   ブラウザでプロジェクトを開いてから 7 日以内で、図の添付には RDM_TOKEN も要る
  HISTACT_URL      既定は https://histact.ldas.jp
"""

from __future__ import annotations

import datetime as _dt
import hashlib
import json
import mimetypes
import os
import platform
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid

__version__ = "0.3.0"

DEFAULT_URL = "https://histact.ldas.jp"
RDF = "http://www.w3.org/1999/02/22-rdf-syntax-ns#"
RDFS = "http://www.w3.org/2000/01/rdf-schema#"
PROV = "http://www.w3.org/ns/prov#"
SCHEMA = "http://schema.org/"
HISREPO = "https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#"

# 作業の種類（start の kind）
KINDS = {
    "extracting": HISREPO + "Extracting",      # 情報の取り出し（計算・集計・可視化）
    "interpreting": HISREPO + "Interpreting",  # 解釈
    "editing": HISREPO + "SourceEditing",      # 史料の編集（翻刻・校訂、OCR など）
    "activity": PROV + "Activity",
}


class HistActError(Exception):
    pass


def _secret(name: str) -> str | None:
    """環境変数、なければ Colab のシークレット。値は表示しない。"""
    value = os.environ.get(name)
    if value:
        return value.strip()
    if "google.colab" in sys.modules:
        try:
            from google.colab import userdata  # type: ignore

            value = userdata.get(name)
            return value.strip() if value else None
        except Exception:  # シークレットが無い・ノートブックに許可していない
            return None
    return None


def _uri(value: str) -> dict:
    return {"type": "uri", "value": value}


def _lit(value: str) -> dict:
    return {"type": "literal", "value": value}


def _environment() -> str:
    """どこで実行しているか。"""
    if "google.colab" in sys.modules:
        return "Google Colab"
    hub = os.environ.get("JUPYTERHUB_API_URL") or os.environ.get("JUPYTERHUB_SERVICE_PREFIX")
    if hub:
        host = urllib.parse.urlparse(os.environ.get("JUPYTERHUB_API_URL", "")).hostname or ""
        return "GakuNin RDM の Jupyter" if "rdm" in host or "nii.ac.jp" in host else "JupyterHub"
    return f"手元の計算機（{platform.system()}）"


def _executed_code() -> tuple[str, str]:
    """実行したコード（ノートブックなら、これまで実行したセルの順）と、その呼び名。"""
    try:
        ip = get_ipython()  # type: ignore[name-defined]  # noqa: F821
        cells = [c for c in ip.user_ns.get("In", []) if c and c.strip()]
        return "\n\n# ---- 次のセル ----\n\n".join(cells), "実行したセル"
    except NameError:
        main = sys.modules.get("__main__")
        path = getattr(main, "__file__", None)
        if path and os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                return f.read(), os.path.basename(path)
    return "", "不明"


def _packages(code: str) -> list[str]:
    """コードが import したライブラリ（標準ライブラリを除く）と、その版。"""
    try:
        from importlib import metadata
    except ImportError:  # pragma: no cover
        return []
    names = set(re.findall(r"^\s*(?:import|from)\s+([A-Za-z_]\w*)", code, flags=re.M))
    std = set(getattr(sys, "stdlib_module_names", ())) | {"histact", "google", "IPython"}
    try:
        dists = metadata.packages_distributions()
    except Exception:
        dists = {}
    out = []
    for name in sorted(names - std):
        for dist in dists.get(name, [name]):
            try:
                out.append(f"{dist} {metadata.version(dist)}")
                break
            except metadata.PackageNotFoundError:
                continue
    return out


class Client:
    """HistAct の REST API（/api-docs）を呼ぶだけの薄い部品。"""

    def __init__(self, project: str, base_url: str | None = None, api_key: str | None = None, rdm_token: str | None = None):
        self.project = project
        self.base = (base_url or _secret("HISTACT_URL") or DEFAULT_URL).rstrip("/")
        self.rdm_token = rdm_token or _secret("RDM_TOKEN")
        # RDM のトークンだけで足りる（HistAct がその場で RDM に権限を確かめる）。API キーがあればそれを使い、
        # RDM のトークンはファイルを置くときだけ添える。
        self.key = api_key or _secret("HISTACT_API_KEY") or self.rdm_token
        if not self.key:
            raise HistActError(
                "鍵がありません。GakuNin RDM の個人用アクセストークンを、Colab なら左の鍵マーク（シークレット）に"
                " RDM_TOKEN という名前で入れ、このノートブックからのアクセスを許可してください"
            )

    def _request(self, method: str, path: str, body: dict | None = None, *, data: bytes | None = None,
                 content_type: str = "application/json", rdm: bool = False, root: bool = False) -> dict:
        url = f"{self.base}/api{path}" if root else f"{self.base}/api/projects/{self.project}{path}"
        headers = {"Authorization": f"Bearer {self.key}", "Content-Type": content_type,
                   "User-Agent": f"histact.py/{__version__}"}
        if rdm and self.rdm_token and self.rdm_token != self.key:
            headers["X-RDM-Access-Token"] = self.rdm_token
        payload = data if data is not None else (json.dumps(body).encode() if body is not None else None)
        req = urllib.request.Request(url, data=payload, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=300) as res:
                return json.loads(res.read() or b"{}")
        except urllib.error.HTTPError as err:
            try:
                detail = json.loads(err.read()).get("error", "")
            except Exception:
                detail = ""
            raise HistActError(f"{method} {path}: {detail or err.reason}（{err.code}）") from None

    def list(self, kind: str, type_iri: str | None = None) -> list[dict]:
        q = {"kind": kind}
        if type_iri:
            q["type"] = type_iri
        return self._request("GET", "/resources?" + urllib.parse.urlencode(q)).get("data", [])

    def create(self, kind: str, type_iri: str, values: dict) -> dict:
        return self._request("POST", "/resources", {"kind": kind, "types": [type_iri], "values": values})["resource"]

    def update(self, resource: dict, values: dict) -> dict:
        return self._request("PUT", f"/resources/{resource['id']}", {"version": resource["version"], "values": values})["resource"]

    def find(self, name_or_iri: str, kind: str = "entity") -> dict:
        rows = self.list(kind)
        hits = [r for r in rows if r["uri"] == name_or_iri] or [r for r in rows if r.get("label") == name_or_iri]
        if not hits:
            raise HistActError(f"「{name_or_iri}」という記録が HistAct にありません。名前をそのまま（または IRI を）指定してください")
        if len(hits) > 1:
            raise HistActError(f"「{name_or_iri}」という名前の記録が {len(hits)} 件あります。IRI で指定してください")
        return hits[0]

    def find_or_create(self, kind: str, type_iri: str, label: str, values: dict | None = None) -> dict:
        for r in self.list(kind, type_iri):
            if r.get("label") == label:
                return r
        return self.create(kind, type_iri, {RDFS + "label": [_lit(label)], **(values or {})})

    def upload(self, name: str, content: bytes) -> str | None:
        """GakuNin RDM に保存して HistAct に登録し、添付ファイルの IRI を返す。RDM のトークンが無ければ None。"""
        if not self.rdm_token:
            return None
        boundary = uuid.uuid4().hex
        mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        body = (
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\n'
            f"Content-Type: {mime}\r\n\r\n"
        ).encode() + content + f"\r\n--{boundary}--\r\n".encode()
        up = self._request("POST", "/storage/osfstorage/upload", data=body,
                           content_type=f"multipart/form-data; boundary={boundary}", rdm=True)
        media = self._request("POST", "/attachments", {"fileId": up["data"]["id"]}, rdm=True)
        return media["resource"]["uri"]

    def page(self, resource: dict) -> str:
        kind = {"activity": "activities", "entity": "entities", "agent": "agents"}[resource["kind"]]
        return f"{self.base}/projects/{self.project}/{kind}/{resource['id']}"


class Run:
    """1 回の実行（作業 1 件）。start() で作り、finish() で HistAct に送る。"""

    def __init__(self, client: Client, title: str, kind: str = "extracting"):
        if kind not in KINDS:
            raise HistActError(f"kind は {', '.join(KINDS)} のいずれかです")
        self.client = client
        self.title = title
        self.kind = kind
        self.started = _dt.datetime.now().astimezone()  # 実行した計算機の時刻（Colab は UTC）
        self._used: list[str] = []
        self._agents: list[str] = []
        self._params: dict = {}
        self._method: str | None = None
        self._figures: list[tuple[str, str, str | None]] = []
        self.finished: dict | None = None

    def used(self, *names_or_iris: str) -> "Run":
        """使ったデータ・史料（HistAct に登録済みのもの）。"""
        for n in names_or_iris:
            self._used.append(self.client.find(n)["uri"])
        return self

    def person(self, *names: str) -> "Run":
        """関わった人（HistAct に登録済みの人）。"""
        for n in names:
            self._agents.append(self.client.find(n, kind="agent")["uri"])
        return self

    def method(self, text: str) -> "Run":
        """方法（例: 社会ネットワーク分析）。"""
        self._method = text
        return self

    def params(self, **values) -> "Run":
        """条件・パラメータ（乱数の種、閾値など）。"""
        self._params.update(values)
        return self

    def figure(self, path: str, title: str, description: str | None = None) -> "Run":
        """できた図（画像ファイル）。finish() で登録する。"""
        if not os.path.exists(path):
            raise HistActError(f"ファイルがありません: {path}")
        self._figures.append((path, title, description))
        return self

    def finish(self, script: str = "ノートブック", url: str | None = None) -> dict:
        """HistAct に記録する。script はスクリプトの名前、url はノートブックの URL（Colab の共有リンクなど）。"""
        if self.finished:
            return self.finished
        c = self.client
        ended = _dt.datetime.now().astimezone()
        stamp = ended.strftime("%Y%m%d-%H%M%S") + "-" + uuid.uuid4().hex[:4]  # RDM は同名のファイルを断るので、毎回違う名前に
        env = _environment()
        code, code_label = _executed_code()
        digest = hashlib.sha256(code.encode()).hexdigest()[:12] if code else None
        packages = _packages(code)
        language = f"Python {platform.python_version()}" + (f"（{'、'.join(packages)}）" if packages else "")

        # ファイルを先に RDM へ（トークンの誤りなどで止まっても、記録が中途半端に残らないように）
        code_name = f"{os.path.splitext(script)[0]}-{digest}-{stamp}.py"
        version = f"sha256:{digest}（{code_label}）" if digest else "不明"
        script_rec = None
        for r in c.list("entity", SCHEMA + "SoftwareSourceCode"):
            if r.get("label") == script and any(v.get("value") == version for v in r["props"].get(SCHEMA + "version", [])):
                script_rec = r
                break
        needs_code = bool(code) and (script_rec is None or not script_rec["props"].get(SCHEMA + "associatedMedia"))
        code_media = c.upload(code_name, code.encode()) if needs_code else None
        figure_media = []
        for path, _title, _description in self._figures:
            base, ext = os.path.splitext(os.path.basename(path))
            with open(path, "rb") as f:
                figure_media.append(c.upload(f"{base}-{stamp}{ext}", f.read()))

        # 実行環境（ソフトウェアとして。同じ名前があれば使い回す）
        runtime = c.find_or_create("agent", PROV + "SoftwareAgent", env,
                                   {SCHEMA + "description": [_lit("ノートブックを実行した環境（histact.py が記録）")]})

        # スクリプト（実行したコードの版ごとに 1 件。同じ版なら使い回す）
        if script_rec is None:
            values = {
                RDFS + "label": [_lit(script)],
                SCHEMA + "version": [_lit(version)],
                SCHEMA + "programmingLanguage": [_lit(language)],
                SCHEMA + "runtimePlatform": [_lit(env)],
            }
            if url:
                values[SCHEMA + "codeRepository"] = [_uri(url)]
            if code_media:
                values[SCHEMA + "associatedMedia"] = [_uri(code_media)]
            script_rec = c.create("entity", SCHEMA + "SoftwareSourceCode", values)
        elif code_media:
            script_rec = c.update(script_rec, {SCHEMA + "associatedMedia": [_uri(code_media)]})

        # 図
        figures = []
        pending = []
        for (path, title, description), media in zip(self._figures, figure_media):
            values = {RDFS + "label": [_lit(title)]}
            if description:
                values[SCHEMA + "description"] = [_lit(description)]
            if media:
                values[SCHEMA + "associatedMedia"] = [_uri(media)]
            else:
                pending.append(title)
            if self._used:
                values[PROV + "wasDerivedFrom"] = [_uri(u) for u in self._used]
            figures.append(c.create("entity", SCHEMA + "ImageObject", values))

        # 作業
        offset = self.started.strftime("%z")
        when = f"{self.started:%Y-%m-%d %H:%M}〜{ended:%H:%M}（UTC{offset[:3]}:{offset[3:]}）"
        values = {
            RDFS + "label": [_lit(self.title)],
            PROV + "startedAtTime": [self.started.strftime("%Y-%m-%d")],
            PROV + "used": [_uri(u) for u in self._used] + [_uri(script_rec["uri"])],
            PROV + "wasAssociatedWith": [_uri(a) for a in self._agents] + [_uri(runtime["uri"])],
            SCHEMA + "description": [_lit(f"ノートブックから記録（{env}、{when}、histact.py {__version__}）")],
        }
        if figures:
            values[PROV + "generated"] = [_uri(f["uri"]) for f in figures]
        if self._method:
            values[HISREPO + "appliedMethod"] = [_lit(self._method)]
        if self._params:
            values[HISREPO + "appliedAlgorithm"] = [_lit("、".join(f"{k}={v}" for k, v in self._params.items()))]
        activity = c.create("activity", KINDS[self.kind], values)

        # 図の側にも「どの作業から生まれたか」を書く（逆向きを知らない読み手でもたどれるように）
        for f in figures:
            c.update(f, {PROV + "wasGeneratedBy": [_uri(activity["uri"])]})

        print(f"HistAct に記録しました: {c.page(activity)}")
        print(f"  スクリプト: {script}（{version}、{language}、{env}）")
        for f in figures:
            print(f"  図: {f['label']}")
        if pending:
            print("  図の画像は添付していません（RDM_TOKEN がありません）。上の記録の画面から添付してください")
        self.finished = {"activity": activity, "script": script_rec, "figures": figures, "runtime": runtime}
        return self.finished


def create_project(title: str, description: str | None = None, *, standard_profiles: bool = True,
                   base_url: str | None = None, rdm_token: str | None = None) -> str:
    """GakuNin RDM に非公開のプロジェクトを作って HistAct に登録し、プロジェクト ID を返す。

    RDM のトークン（RDM_TOKEN）が要る。作った人が RDM の管理者になる。標準の入力項目も入れる。
    同じ名前でも新しく作るので、2 回実行すると 2 つできる。
    """
    c = Client("", base_url, None, rdm_token)
    if not c.rdm_token:
        raise HistActError("プロジェクトを作るには GakuNin RDM のトークン（RDM_TOKEN）が要ります")
    c.key = c.rdm_token
    body = {"title": title, "standardProfiles": standard_profiles}
    if description:
        body["description"] = description
    res = c._request("POST", "/projects", body, root=True)
    p = res["project"]
    print(f"プロジェクトを作りました: {p['id']}  {p['title']}")
    print(f"  RDM:     {p['rdmUrl']}")
    print(f"  HistAct: {p['histactUrl']}")
    return p["id"]


def start(project: str, title: str, *, kind: str = "extracting", base_url: str | None = None,
          api_key: str | None = None, rdm_token: str | None = None) -> Run:
    """実行の記録を始める。project は GakuNin RDM のプロジェクト ID（URL の 5 文字）。"""
    return Run(Client(project, base_url, api_key, rdm_token), title, kind)
