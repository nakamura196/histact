# Running a whole research flow with the CLI only

For people and AI agents. It covers the full path **create a project → load records → check → export** with the
`hisrepo` CLI and nothing else (no browser, no web form). The worked example is the fictional demo data
(`scripts/demo/demo-data.ttl`: a survey of village documents, 8 records plus input forms), but every step applies to any data.

Reference for each command: [README.md §4](./README.md) (CLI) and §5 (RDF import and export).
The API itself is described in `/api/openapi.json`.

## 0. How it works, in five lines

- Turtle is read **on your machine**. The CLI sends the server JSON batches of 200 records, so the server never parses a whole file.
- Every import is idempotent (graph union): sending the same file twice changes nothing. A failed import can simply be run again.
- Nothing the server is sent is dropped: all predicates are stored. `rdf verify` proves it after the fact.
- Write access is checked live against GakuNin RDM with your personal access token.
- Add `--json` to any command for machine-readable output. Exit codes tell failures apart (table in section 7).

## 1. Prerequisites

| What | Where it comes from |
|---|---|
| Node.js and `npm ci` in this repository | `AGENTS.md` |
| A GakuNin RDM **personal access token** with write scope (`osf.full_write`) | RDM → Settings → Personal access tokens. **This is the only step a human must do.** |
| The token stored in 1Password | never in a file, never in the chat, never on a command line |
| `op` (1Password CLI) signed in | `brew install 1password-cli` |

The token is read at the moment of use and handed to the CLI as an environment variable:

```zsh
export HISREPO_URL=https://histact.ldas.jp
export HISREPO_API_KEY="$(op read 'op://Personal/<item>/credential')"   # the RDM token; see the note below
```

`HISREPO_API_KEY` also accepts an RDM token (a HistAct API key `hisrepo_...` can read, but **cannot create projects**;
see [README.md §1](./README.md)). The CLI can read 1Password itself with `HISREPO_API_KEY_OP='op://Personal/<item>/credential'`.
Do not pass the token with `--api-key`; the CLI refuses it because it would stay in the shell history.

Check that it works:

```zsh
npm run -s hisrepo -- me
```

Expected: `user: <your RDM id> <your name>` and a table of your projects. Exit code 0.
`401 invalid_rdm_token` means the token is expired or revoked; `401 rdm_unavailable` means RDM could not be reached (retry later).

## 2. Practice locally first (no production, no real RDM)

Everything below can be rehearsed against a local server and a mock of GakuNin RDM. Use project ids that start with `zz`.

```zsh
npm run db:up                                          # local Postgres on 127.0.0.1:54329
npm run -s web:build                                   # once, before wrangler dev
MOCK_NEW_PROJECT_ID=zzcliguide MOCK_RDM_PORT=4012 DEMO_PROJECT_ID=zzclidemo npx tsx scripts/demo/mock-rdm.ts   # background
WORKER_PORT=8791 MOCK_RDM_PORT=4012 zsh scripts/dev/worker-dev.zsh --inspector-port 9331                    # background
export HISREPO_URL=http://localhost:8791
export HISREPO_API_KEY=any-string                      # the mock accepts any bearer token as the demo user
```

`MOCK_NEW_PROJECT_ID` makes the first project the mock creates get a predictable id (real RDM mints a random 5-character id).
Pick ports that are free on your machine, and stop the servers by PID when you are done.

## 3. Create the project

```zsh
npm run -s hisrepo -- projects create "Survey of village documents (demo)" --description "Fictional research records for the CLI walkthrough" --json
```

Expected (exit code 0):

```json
{ "project": { "id": "zzcliguide", "title": "Survey of village documents (demo)", "rdmUrl": "https://rdm.example/zzcliguide/", "histactUrl": "http://histact.ldas.jp/projects/zzcliguide" },
  "standardProfiles": { "created": 16 } }
```

The project is created **private** on GakuNin RDM, registered in HistAct, and given the 16 standard input forms.
Keep the id: `ID=$(npm run -s hisrepo -- projects create "…" --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["project"]["id"])')`.

| Failure | Meaning |
|---|---|
| 403 `rdm_token_required` | you used a HistAct API key; use the RDM personal access token |
| 400 `bad_request` | empty or too long title (200 characters) or description (2000) |
| 401 `invalid_rdm_token` / `session_expired` | token expired or revoked |

## 4. Turn the data into Turtle (offline, no database)

The IRIs of every record contain the project id, so make the file **for this project**:

```zsh
npx tsx scripts/demo/emit-demo-ttl.ts --project "$ID" -o case.ttl
```

Expected: `wrote case.ttl: graph https://api.rdm.nii.ac.jp/v2/nodes/<id>/`.
The same command always gives the same file for the same project id. With your own data, write the Turtle the same way:
the base IRI is `https://api.rdm.nii.ac.jp/v2/nodes/<id>/`, and records live under `activities/`, `entities/` and `agents/`.

Two rules that cost time when ignored:

- Record ids are global across all projects. The UUID at the end of each IRI is derived from the project id, so a file made for
  project A cannot be loaded into project B by rewriting the IRIs; the server answers 409 `resource_id_in_use` and writes nothing.
- A file whose IRIs name *another* project is accepted as it is (the records get new ids and keep the old IRIs).
  The CLI prints a `warning:` line in that case. This is rarely what you want.

## 5. Dry run, then import

```zsh
npm run -s hisrepo -- rdf import "$ID" case.ttl --dry-run
```

Expected (exit code 0, nothing is written):

```
試行（書き込みなし）/ dry run — nothing written
project zzcliguide  graph https://api.rdm.nii.ac.jp/v2/nodes/zzcliguide/
input: 35 subjects, 204 triples
would be created 35, updated 0, unchanged 0, reclassified 0
KIND      CREATED  UPDATED  UNCHANGED
schema    5        0        0
profile   22       0        0
entity    4        0        0
agent     2        0        0
activity  2        0        0
triples added: 204
```

The demo file also carries class labels (`schema`) and input forms (`profile`); the research records are the 8 rows below them.

Read it like this: `input` is what the file holds, `created` should equal the number of records you expect, and `triples added` should
equal the triples in the file on a first import. On a second run everything is `unchanged`. Then import for real:

```zsh
npm run -s hisrepo -- rdf import "$ID" case.ttl
```

The output has the same shape, headed `取り込みました / imported`. Add `--json` for the full answer (including a sample of created records).

## 6. Check by export

Two ways, use both:

```zsh
npm run -s hisrepo -- rdf verify "$ID" case.ttl          # every triple of the file is in the project?
npm run -s hisrepo -- rdf export "$ID" -o export.ttl     # the whole project as Turtle
```

`rdf verify` prints `一致 / identical: …`, the number of subjects and triples found, and exits 0. When something is missing it lists the
missing triples per predicate and exits 1, so an agent can branch on the exit code. (The export also contains the 16 input forms, so
it has more subjects than the file.)

In the example: `一致 / identical`, 35 subjects and 204 of 204 triples found, exit code 0.
To compare independently of the CLI, count classes and predicates in both files with any RDF library.
For questions across the whole graph, query the exported Turtle locally (for example with Python's `rdflib`).

## 6b. Browse what you imported

`rdf verify` says the triples are there; these read-only commands show the records the way a person would look for them.
The output below is from the local rehearsal in section 2 (project `zzcliguide`, 2026-12-10), shortened.

**How much is there:**

```zsh
npm run -s hisrepo -- stats "$ID"            # counts by kind and class, data-quality hints (add --json for everything)
```
```
total          8
records        {"activity":2,"entity":4,"agent":2}
settings       {"profiles":20,"vocabulary":5}
quality        {"missingLabel":{"count":0,...},"activitiesMissingDates":{"count":0,...}}
```

**List by kind or by class:**

```zsh
npm run -s hisrepo -- resources list "$ID" --kind activity                      # the research steps
npm run -s hisrepo -- resources list "$ID" --kind agent                         # people and organisations
npm run -s hisrepo -- resources list "$ID" --type hisrepo:HistoricalKnowledge   # the findings
```
```
ID                                    KIND    TYPES                        LABEL
1f1d150e-4b9c-48e1-a390-d93c3bc22ef9  entity  hisrepo:HistoricalKnowledge  天保期のA村では戸数が減少していた
(1 件)
```
`classes "$ID"` lists the class names you can pass to `--type`.

**Find by words:**

```zsh
npm run -s hisrepo -- search "$ID" 宗門 --limit 5
```
```
97a49d6c-…  activity  hisrepo:Extracting     宗門人別改帳からの戸数の抽出
c72d11bd-…  entity    hisrepo:PrimarySource  A村 宗門人別改帳（天保5年）
(2 件)
```

**Open one record and follow its links:**

```zsh
npm run -s hisrepo -- resources get "$ID" 1f1d150e-4b9c-48e1-a390-d93c3bc22ef9
```
```
uri:      https://api.rdm.nii.ac.jp/v2/nodes/zzcliguide/entities/k-001
types:    hisrepo:HistoricalKnowledge
label:    天保期のA村では戸数が減少していた
props:
  rdfs:label           "天保期のA村では戸数が減少していた"
  prov:wasGeneratedBy  <…/activities/97a49d6c-b504-52e8-862f-97d9557c757c>   (the step that produced it)
```
The last path segment of each link is the id to pass to the next `resources get`, so an agent can walk the provenance one hop at a time.
For whole-graph questions, export once and query locally instead (section 6).
Records whose IRI does not end in a UUID (here `entities/k-001`, `agents/hanako`) keep their IRI and are given a new id by the server.

**A table for people (Excel):**

```zsh
npm run -s hisrepo -- rdf export "$ID" --format csv -o records.csv
```
One row per record with the columns kind, title, description, dates, people, place, sources used, outputs and IRI
(header in Japanese; `--lang en` for English). In the example: 8 records.

**In the browser:** the same project is at `https://<your HistAct>/projects/<ID>` after signing in with GakuNin RDM.
The CLI never needs the browser; the address is for handing the result to a person.

## 7. Reading failures

| Exit code | HTTP / code | What to do |
|---|---|---|
| 0 | | success |
| 2 | | wrong usage (missing argument, unknown prefix) |
| 3 | 401 `invalid_rdm_token`, `rdm_unavailable`, `session_expired`; 403 `access_forbidden`, `write_forbidden` | token invalid, or its owner is not a contributor with write permission on this project. A mistyped project id gives the same 403 |
| 4 | 404 | not found |
| 5 | 409 `resource_id_in_use` | the file was made for another project; regenerate it with `--project <this id>` (section 4) |
| 5 | 409 (version conflict) | for `resources update`: read again, then retry |
| 6 | 400 | invalid input; the message names the field. A Turtle syntax error is reported here, before anything is sent |
| 7 | | cannot reach the server (`HISREPO_URL`) |
| 1 | `rdf verify` | the file and the project differ |
| 1 | 500 | server error; the import is idempotent, so run the same command again. If `rdf import` fails every time, the batch is probably too slow for the 5-second transaction limit in production: add `--batch-size 25` (section 9) |

A half-finished import is safe: run the same `rdf import` again and the rest is added.
Limits: 500 records or 4 MB per request (the CLI stays far below both), 413 beyond them.

## 8. Known gaps

- Predicates that the input forms of a project do not have a field for (for example `dcterms:source` or `hisrepo:sourceLocator` on a new
  project) are stored and exported but not shown in the edit forms. Add the fields with `profiles create --from-json`.
- A dry run reports counts, not the vocabulary: it cannot tell you that a predicate is unknown to the app. Nothing is dropped, so use `rdf verify`.
- `projects create` only works with an RDM token, not with a HistAct API key (by design: it creates the project on RDM).

## 8b. Members (GakuNin RDM contributors)

`hisrepo members` talks to GakuNin RDM directly, not to HistAct, so `HISREPO_API_KEY` must be an RDM personal access token
(scopes `osf.full_read`, `osf.full_write`). A HistAct key (`hisrepo_...`) is refused with a bilingual message (exit 3).
The base URL is `RDM_API_BASE` (default `https://api.rdm.nii.ac.jp/v2`).

```zsh
npm run -s hisrepo -- members find "Tanaka Ichiro"       # id, registration date, institutions
npm run -s hisrepo -- members add "$ID" <rdm-user-id> --dry-run
npm run -s hisrepo -- members add "$ID" <rdm-user-id> --permission write
npm run -s hisrepo -- members list "$ID"
```

People often have more than one RDM account. `find` shows the registration date and institutions so you can pick the right id; ask the owner if still unsure.
`add` does nothing when the user is already a member. RDM may send the added person an email. Add `--json` for machine-readable output.
Test only against the mock RDM (`scripts/demo/mock-rdm.ts`, project ids starting with `zz`).

## 9. The same sequence for production (do not run before the owner has prepared the token)

Before the first run: the token item exists in 1Password, and `case.ttl` is your own data written for the new project id (section 4).

```zsh
export HISREPO_URL=https://histact.ldas.jp
export HISREPO_API_KEY="$(op read 'op://Personal/<item>/credential')"
npm run -s hisrepo -- me
ID=$(npm run -s hisrepo -- projects create "<title>" --description "<description>" --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["project"]["id"])')
# write case.ttl for "$ID" here
npm run -s hisrepo -- rdf import "$ID" case.ttl --dry-run
npm run -s hisrepo -- rdf import "$ID" case.ttl --batch-size 25
npm run -s hisrepo -- rdf verify "$ID" case.ttl
npm run -s hisrepo -- rdf export "$ID" -o export.ttl
unset HISREPO_API_KEY
```

Why `--batch-size 25` in production: the server writes one batch in one database transaction and production stops a transaction after 5 seconds. A batch of 190 records took 5.3 s on 2026-12-10, so the whole batch was rolled back (HTTP 500; the Worker log says `expired transaction`). Nothing is left behind, so re-running with smaller batches is safe. The local database is fast enough that this never shows up in sections 3 to 6.

Expected: the dry run, import and `rdf verify` read as in sections 5 and 6, with your own counts.
The project is private; making it public is done on GakuNin RDM. To add a collaborator afterwards: `npm run -s hisrepo -- members add "$ID" <rdm-user-id>` (see section 8b; the key must be the RDM token).
