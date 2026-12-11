"""
End-to-end test of public/histact.py (recording from a notebook) against a RUNNING local server.

Prerequisites (this script starts nothing itself; local only):
  DEMO_PROJECT_ID=zzpy1 MOCK_RDM_PORT=4321 npx tsx scripts/demo/mock-rdm.ts
  WORKER_PORT=3121 MOCK_RDM_PORT=4321 npm run demo:app
  HISTACT_API_KEY=$(DEV_USER_ID=demouser npm run -s dev:key -- zzpy1 | tail -1)
Usage:
  HISTACT_URL=http://localhost:3121 HISTACT_API_KEY=... python3 scripts/dev/test-histact-py.py [zzpy1]

Checks: records without an RDM token (figure not attached) → with the mock RDM token (figure and executed
code attached, script version reused on the same code) → another person's RDM token is refused before
anything is written → notebook cells (IPython `In`) become the script version → the RDM token alone (no API
key) records and attaches; someone else's / an expired RDM token is refused → a project is created on RDM with
the RDM token, not with an API key → the RDF export has the
PROV chain figure → activity → dataset / script, and schema:runtimePlatform.
"""

import builtins
import os
import sys
import tempfile
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "public"))
import histact  # noqa: E402

P = sys.argv[1] if len(sys.argv) > 1 else "zzpy1"
if not P.startswith("zz"):
    sys.exit("テスト用プロジェクト（zz で始まる ID）だけを対象にします")
URL = os.environ.get("HISTACT_URL", "")
if not URL.startswith(("http://localhost", "http://127.0.0.1")):
    sys.exit("ローカルのサーバーだけを対象にします（HISTACT_URL）")
os.environ.pop("RDM_TOKEN", None)
MOCK_TOKEN = "mock-demo-token"  # the mock RDM treats any other token as the demo user
PNG = os.path.join(ROOT, "scripts/demo/seed/usecase-c/network.png")

failures = []


def check(name, ok, detail=""):
    print(f"{'PASS' if ok else 'FAIL'} {name}{'' if ok else f' — {detail}'}")
    if not ok:
        failures.append(name)


def values(resource, pred):
    return [v["value"] for v in resource["props"].get(pred, [])]


c = histact.Client(P)
dataset = c.find_or_create("entity", histact.SCHEMA + "Dataset", "テスト用データセット")
person = c.find_or_create("agent", histact.PROV + "Person", "テスト 太郎")


def run(title, rdm=None, script="test.ipynb"):
    r = histact.start(P, title, rdm_token=rdm)
    r.used("テスト用データセット").person("テスト 太郎").method("テストの方法").params(seed=1, k=3)
    r.figure(PNG, f"{title}の図")
    return r.finish(script=script, url="https://colab.research.google.com/drive/EXAMPLE")


# 1. no RDM token
out = run("RDM なし")
act, fig, scr = out["activity"], out["figures"][0], out["script"]
check("activity uses dataset and script", set(values(act, histact.PROV + "used")) == {dataset["uri"], scr["uri"]})
check("activity associated with person and runtime", set(values(act, histact.PROV + "wasAssociatedWith")) == {person["uri"], out["runtime"]["uri"]})
check("activity generated the figure", values(act, histact.PROV + "generated") == [fig["uri"]])
check("parameters are written", values(act, histact.HISREPO + "appliedAlgorithm") == ["seed=1、k=3"])
fig = c._request("GET", f"/resources/{fig['id']}")["resource"]
check("figure points back to the activity", values(fig, histact.PROV + "wasGeneratedBy") == [act["uri"]])
check("figure derived from dataset", values(fig, histact.PROV + "wasDerivedFrom") == [dataset["uri"]])
check("figure not attached without RDM token", not values(fig, histact.SCHEMA + "associatedMedia"))
check("script has runtime platform", values(scr, histact.SCHEMA + "runtimePlatform") != [])
check("script has the notebook URL", values(scr, histact.SCHEMA + "codeRepository") == ["https://colab.research.google.com/drive/EXAMPLE"])

# 2. with the (mock) RDM token: same code → same script record, code attached now
out2 = run("RDM あり", rdm=MOCK_TOKEN)
check("same code reuses the script record", out2["script"]["id"] == scr["id"])
check("executed code attached to the script", len(values(out2["script"], histact.SCHEMA + "associatedMedia")) == 1)
check("figure attached", len(values(out2["figures"][0], histact.SCHEMA + "associatedMedia")) == 1)
check("runtime agent reused", out2["runtime"]["id"] == out["runtime"]["id"])

# 3. someone else's RDM token: refused, nothing written
before = len(c.list("entity")) + len(c.list("activity")) + len(c.list("agent"))
try:
    run("別人のトークン", rdm="outsider-token")
    check("other person's RDM token refused", False, "no error")
except histact.HistActError as e:
    check("other person's RDM token refused", "持ち主" in str(e), str(e))
after = len(c.list("entity")) + len(c.list("activity")) + len(c.list("agent"))
check("nothing written when refused", before == after, f"{before} → {after}")


# 4. notebook: the executed cells are the script version
class FakeIPython:
    user_ns = {"In": ["", "import csv\nimport numpy", "x = 1  # セル 2"]}


builtins.get_ipython = lambda: FakeIPython()
try:
    out4 = run("ノートブック", script="nb.ipynb")
    version = values(out4["script"], histact.SCHEMA + "version")[0]
    check("notebook cells become the version", version.endswith("（実行したセル）"), version)
finally:
    del builtins.get_ipython

# 6. RDM token alone (no HistAct API key): permissions checked live against RDM, figure attached
out6 = histact.Run(histact.Client(P, api_key=MOCK_TOKEN, rdm_token=MOCK_TOKEN), "RDM のトークンだけ")
out6.used("テスト用データセット").figure(PNG, "RDM のトークンだけの図")
res6 = out6.finish(script="test.ipynb")
check("RDM token alone records the run", res6["activity"]["label"] == "RDM のトークンだけ")
check("RDM token alone attaches the figure", len(values(res6["figures"][0], histact.SCHEMA + "associatedMedia")) == 1)

before = len(c.list("entity")) + len(c.list("activity")) + len(c.list("agent"))
for label, token, expect in [("other person's RDM token as bearer", "outsider-token", "権限"),
                             ("expired RDM token as bearer", "expired-token", "トークン")]:
    try:
        r = histact.Run(histact.Client(P, api_key=token, rdm_token=token), label)
        r.used("テスト用データセット")
        r.finish(script="test.ipynb")
        check(label + " refused", False, "no error")
    except histact.HistActError as e:
        check(label + " refused", expect in str(e), str(e))
after = len(c.list("entity")) + len(c.list("activity")) + len(c.list("agent"))
check("nothing written by refused RDM tokens", before == after, f"{before} → {after}")

# 7. create a project on RDM (mock) with the RDM token; an API key alone cannot
new_id = histact.create_project("テストで作ったプロジェクト", "試験", rdm_token=MOCK_TOKEN)
check("create_project returns an RDM id", new_id.startswith("zz") and len(new_id) == 5, new_id)
try:
    c._request("POST", "/projects", {"title": "API キーだけ"}, root=True)
    check("API key alone cannot create a project", False, "no error")
except histact.HistActError as e:
    check("API key alone cannot create a project", "403" in str(e), str(e))

# 5. RDF export: the chain is there in standard vocabularies
req = urllib.request.Request(f"{URL}/api/projects/{P}/rdf/export?format=turtle", headers={"Authorization": f"Bearer {c.key}"})
ttl = urllib.request.urlopen(req).read().decode()
check("export has runtimePlatform", "runtimePlatform" in ttl)
check("export has wasGeneratedBy", "wasGeneratedBy" in ttl)

print(f"\n{'OK' if not failures else f'{len(failures)} failed'}")
sys.exit(1 if failures else 0)
