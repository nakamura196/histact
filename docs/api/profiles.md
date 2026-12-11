# Profiles & classes API

SHACL profiles (sh:NodeShape + sh:PropertyShape) are stored as `resources`
rows (kind `profile`). Reads need no auth; writes need a browser session or
`Authorization: Bearer <API key>` with RDM write permission (`assertCanWrite`).
Errors are `{ error, fieldErrors? }`; conflicts are `409 { error, currentVersion }`.
IRIs in request bodies may be prefixed names (`hisrepo:`, `prov:`, `schema:`,
`xsd:`, `sh:`, `rdfs:`, `dcterms:`, `foaf:`, `skos:`, `owl:`).

## Which profile applies to a class

Among live profiles whose `sh:targetClass` equals the class exactly, the one
with the latest `updatedAt` wins (ties: smallest IRI). Saving, duplicating or
importing a profile therefore makes it the active one. No subclass inference.
`GET .../profiles` exposes `activeFor` and `sameTargetProfiles`;
`GET .../profiles/for-class` lists all `candidates`.

## Endpoints

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| GET | `/api/projects/{id}/profiles` | | `{ data: ProfileSummary[], count }` |
| POST | `/api/projects/{id}/profiles` | `ProfileInput` (targetClass required) | `201 { profile }` |
| GET | `/api/projects/{id}/profiles/{profileId}` | | `{ profile: ProfileDetail }` |
| PUT | `/api/projects/{id}/profiles/{profileId}` | `ProfileInput & { version }` | `{ profile, stats }` / 409 |
| DELETE | `/api/projects/{id}/profiles/{profileId}` | `?version=N` | 204 / 409 |
| POST | `/api/projects/{id}/profiles/{profileId}/duplicate` | `{ label?, targetClass? }` | `201 { profile }` |
| POST | `/api/projects/{id}/profiles/import` | Turtle (`text/turtle`) or `{ turtle }`; `?dryRun=1` | `{ data, created, dryRun }` |
| GET | `/api/projects/{id}/profiles/for-class` | `?class=<iri>` | `{ class, profile, profileId, candidates }` |
| GET | `/api/projects/{id}/profiles/predicates` | `?domain=<iri>` | `{ data: PredicateInfo[], count }` |
| GET | `/api/projects/{id}/classes` | `?kind=activity\|entity\|agent` | `{ kind, roots, classes: ClassNode[], count }` |

Legacy (kept response shapes, now Postgres): `GET /api/profiles?targetClass=&projectUri=`,
`GET /api/profiles/list?projectId=`, `GET /api/activity-classes?projectUri=[&all=1]`.

```jsonc
// ProfileInput
{
  "label": "収集",
  "targetClass": "hisrepo:Collecting",
  "description": "任意",
  "properties": [
    // uri: optional, from GET, keeps the PropertyShape's identity on PUT
    { "path": "rdfs:label", "name": "タイトル", "datatype": "xsd:string", "minCount": 1, "maxCount": 1 },
    { "path": "prov:used", "name": "利用した史料", "nodeKind": "sh:IRI", "class": "hisrepo:Source" }
  ]
}
```

Validation: IRIs; unique `path`; `minCount <= maxCount` (non-negative integers);
`datatype` ∈ xsd:string, rdf:langString, xsd:dateTime, xsd:date, xsd:integer,
xsd:decimal, xsd:boolean, xsd:anyURI; `nodeKind` ∈ the six sh:nodeKind values;
a datatype cannot be combined with `class` or `nodeKind sh:IRI`.

Write semantics: one transaction. New IRIs are
`https://api.rdm.nii.ac.jp/v2/nodes/{id}/profiles/{uuid}` and
`.../profiles/{uuid}/properties/{uuid}` (the uuid is also the row id).
PUT replaces the profile: properties match existing rows by `uri`, then by
`path`; unmatched rows are soft-deleted; `sh:order` is rewritten as the array
position; triples the editor does not manage (e.g. `sh:in`) are kept; every
changed row gets a `ResourceRevision`. A PropertyShape shared with another
profile is copied, never edited in place.

## CLI example

```zsh
KEY=... ; B=http://localhost:3000/api/projects/zzexample
curl -s -X POST $B/profiles -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' -d @profile.json
curl -s -X POST "$B/profiles/import?dryRun=1" -H "Authorization: Bearer $KEY" -H 'Content-Type: text/turtle' --data-binary @shapes.ttl
```
