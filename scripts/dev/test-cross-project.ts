/**
 * Unit & real-JDH-dataset tests for cross-project comparison (src/lib/cross-project/match.ts)
 * and JDH case builder (scripts/cases/lib/jdh-builder.ts).
 *
 *   npx tsx scripts/dev/test-cross-project.ts
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { NS } from '../../src/lib/rdf/terms';
import {
  compareAcrossProjects,
  normalizeDoi,
  normalizeExternalUrl,
  type CrossProjectResourceRow,
  type ProjectInfo,
} from '../../src/lib/cross-project/match';
import { buildJdhCase, JDH_CASE_SLUGS, loadJdhCaseDir } from '../cases/lib/jdh-builder';
import { classify } from '../../src/lib/store/classify';
import { deriveNotebookLinks } from '../../src/lib/notebook/binder';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
}

const H = NS.hisrepo;
const P = NS.prov;
const S = NS.schema;
const CITO = 'http://purl.org/spar/cito/';

test('normalizeDoi handles URL, dx.doi.org, and doi: prefix', () => {
  assert.equal(normalizeDoi('https://doi.org/10.1515/JDH-2021-1004'), 'doi:10.1515/jdh-2021-1004');
  assert.equal(normalizeDoi('http://dx.doi.org/10.1515/jdh-2021-1004/'), 'doi:10.1515/jdh-2021-1004');
  assert.equal(normalizeDoi('doi:10.5281/zenodo.4888168'), 'doi:10.5281/zenodo.4888168');
  assert.equal(normalizeDoi('https://example.org/not-a-doi'), null);
});

test('normalizeExternalUrl strips protocol, www, trailing slash, fragment, utm params, and ignores RDM nodes', () => {
  const a = normalizeExternalUrl('http://www.pandas.pydata.org/?utm_source=ref#top');
  const b = normalizeExternalUrl('https://pandas.pydata.org');
  assert.ok(a && b);
  assert.equal(a.key, b.key);
  assert.equal(a.key, 'url:pandas.pydata.org');
  assert.equal(normalizeExternalUrl('https://api.rdm.nii.ac.jp/v2/nodes/zz1/entities/123'), null);
  assert.equal(normalizeExternalUrl('not-a-url'), null);
});

test('Edge cases: 0 projects, 1 project, and disjoint projects', () => {
  const empty = compareAcrossProjects([], []);
  assert.equal(empty.totalGroups, 0);
  assert.deepEqual(empty.groups, []);

  const oneProj: ProjectInfo[] = [{ id: 'p1', title: 'Project 1' }];
  const oneRow: CrossProjectResourceRow[] = [
    { id: 'r1', projectId: 'p1', uri: 'urn:p1:pleiades', kind: 'entity', types: [`${S}Dataset`], label: 'Pleiades', props: {} },
  ];
  assert.equal(compareAcrossProjects(oneProj, oneRow, { minProjects: 2 }).totalGroups, 0);
  assert.equal(compareAcrossProjects(oneProj, oneRow, { minProjects: 1 }).totalGroups, 1);

  const disjoint = compareAcrossProjects(
    [{ id: 'p1', title: 'P1' }, { id: 'p2', title: 'P2' }],
    [
      { id: 'r1', projectId: 'p1', uri: 'urn:p1:a', kind: 'entity', types: [`${S}Dataset`], label: 'Alpha', props: {} },
      { id: 'r2', projectId: 'p2', uri: 'urn:p2:b', kind: 'entity', types: [`${S}Dataset`], label: 'Beta', props: {} },
    ]
  );
  assert.equal(disjoint.totalGroups, 0);
});

test('Shared resource (Pleiades) across two projects traces different activities and findings', () => {
  const projects: ProjectInfo[] = [
    { id: 'p1', title: 'Epigraphy Study' },
    { id: 'p2', title: 'Trade Routes Study' },
  ];
  const rows: CrossProjectResourceRow[] = [
    // Project 1: Pleiades (with URL) -> Collecting -> Dataset -> Interpreting -> Finding 1
    {
      id: 'p1-pl', projectId: 'p1', uri: 'urn:p1:pleiades', kind: 'entity',
      types: [`${S}Dataset`], label: 'Pleiades Gazetteer',
      props: { [`${S}url`]: [{ type: 'literal', value: 'https://pleiades.stoa.org/' }] },
    },
    {
      id: 'p1-act', projectId: 'p1', uri: 'urn:p1:act1', kind: 'activity',
      types: [`${H}Extracting`], label: 'Geocode inscriptions',
      props: {
        [`${P}used`]: [{ type: 'uri', value: 'urn:p1:pleiades' }],
        [`${P}generated`]: [{ type: 'uri', value: 'urn:p1:find1' }],
      },
    },
    {
      id: 'p1-find', projectId: 'p1', uri: 'urn:p1:find1', kind: 'entity',
      types: [`${H}HistoricalKnowledge`], label: 'Epigraphic density peaks in 2nd c. AD',
      props: {},
    },
    // Project 2: Pleiades (different casing/www URL) -> Extracting -> Finding 2 (via wasDerivedFrom)
    {
      id: 'p2-pl', projectId: 'p2', uri: 'urn:p2:pleiades', kind: 'entity',
      types: [`${S}Dataset`], label: 'Ｐｌｅｉａｄｅｓ',
      props: { [`${S}url`]: [{ type: 'literal', value: 'http://www.pleiades.stoa.org' }] },
    },
    {
      id: 'p2-act', projectId: 'p2', uri: 'urn:p2:act2', kind: 'activity',
      types: [`${H}Interpreting`], label: 'Map Mediterranean ports',
      props: { [`${P}used`]: [{ type: 'uri', value: 'urn:p2:pleiades' }] },
    },
    {
      id: 'p2-find', projectId: 'p2', uri: 'urn:p2:find2', kind: 'entity',
      types: [`${H}HistoricalDescription`], label: 'Maritime connectivity shifted westward',
      props: { [`${P}wasDerivedFrom`]: [{ type: 'uri', value: 'urn:p2:pleiades' }] },
    },
  ];

  const res = compareAcrossProjects(projects, rows);
  assert.equal(res.totalGroups, 1);
  const g = res.groups[0];
  assert.equal(g.matchBasis, 'url');
  assert.equal(g.projectCount, 2);
  assert.equal(g.category, 'source');
  assert.equal(g.occurrences.length, 2);
  assert.equal(g.occurrences[0].findings[0].label, 'Epigraphic density peaks in 2nd c. AD');
  assert.equal(g.occurrences[1].findings[0].label, 'Maritime connectivity shifted westward');
});

test('Shared cited work matched by DOI traces CiTO findings in each project', () => {
  const projects: ProjectInfo[] = [{ id: 'p1', title: 'P1' }, { id: 'p2', title: 'P2' }];
  const rows: CrossProjectResourceRow[] = [
    {
      id: 'c1', projectId: 'p1', uri: 'urn:p1:c1', kind: 'entity',
      types: [`${H}SecondarySource`], label: 'Smith 2010',
      props: { [`${S}sameAs`]: [{ type: 'literal', value: 'https://doi.org/10.1234/smith.2010' }] },
    },
    {
      id: 'f1', projectId: 'p1', uri: 'urn:p1:f1', kind: 'entity',
      types: [`${H}HistoricalKnowledge`], label: 'Supports Smith 2010',
      props: { [`${CITO}supports`]: [{ type: 'uri', value: 'urn:p1:c1' }] },
    },
    {
      id: 'c2', projectId: 'p2', uri: 'urn:p2:c2', kind: 'entity',
      types: [`${H}SecondarySource`], label: 'Smith (2010) Roman Economy',
      props: { [`${S}sameAs`]: [{ type: 'literal', value: 'doi:10.1234/SMITH.2010' }] },
    },
    {
      id: 'f2', projectId: 'p2', uri: 'urn:p2:f2', kind: 'entity',
      types: [`${H}HistoricalKnowledge`], label: 'Disputes Smith 2010 in Gaul',
      props: { [`${CITO}disputes`]: [{ type: 'uri', value: 'urn:p2:c2' }] },
    },
  ];
  const res = compareAcrossProjects(projects, rows);
  assert.equal(res.totalGroups, 1);
  assert.equal(res.groups[0].matchBasis, 'doi');
  assert.equal(res.groups[0].category, 'cited');
  assert.equal(res.groups[0].occurrences[0].findings[0].label, 'Supports Smith 2010');
  assert.equal(res.groups[0].occurrences[1].findings[0].label, 'Disputes Smith 2010 in Gaul');
});

test('Distinct article.ipynb repos are NOT falsely merged by label', () => {
  const projects: ProjectInfo[] = [{ id: 'p1', title: 'P1' }, { id: 'p2', title: 'P2' }];
  const rows: CrossProjectResourceRow[] = [
    {
      id: 'nb1', projectId: 'p1', uri: 'urn:p1:nb', kind: 'entity',
      types: [`${S}SoftwareSourceCode`], label: 'article.ipynb',
      props: { [`${S}codeRepository`]: [{ type: 'literal', value: 'https://github.com/org/paper-1' }] },
    },
    {
      id: 'nb2', projectId: 'p2', uri: 'urn:p2:nb', kind: 'entity',
      types: [`${S}SoftwareSourceCode`], label: 'article.ipynb',
      props: { [`${S}codeRepository`]: [{ type: 'literal', value: 'https://github.com/org/paper-2' }] },
    },
  ];
  const res = compareAcrossProjects(projects, rows);
  assert.equal(res.totalGroups, 0);
});

test('All 4 real JDH case studies build cleanly, yield Binder links, and share software across projects', () => {
  const projects: ProjectInfo[] = [];
  const allRows: CrossProjectResourceRow[] = [];
  let totalBinderLinks = 0;

  for (const slug of JDH_CASE_SLUGS) {
    const dir = join(__dirname, '..', 'cases', slug);
    const { caseFile, refs } = loadJdhCaseDir(dir);
    const built = buildJdhCase(caseFile, refs);
    assert.ok(built.subjects.length >= 90, `${slug} should have >= 90 subjects`);
    projects.push({ id: built.projectId, title: built.projectTitle });

    for (let i = 0; i < built.subjects.length; i++) {
      const s = built.subjects[i];
      const kind = classify(s.types);
      const label = s.props[`${NS.rdfs}label`]?.[0]?.value ?? null;
      allRows.push({
        id: `${built.projectId}-${i}`,
        projectId: built.projectId,
        uri: s.uri,
        kind,
        types: s.types,
        label,
        props: s.props,
      });

      const urls = [
        ...(s.props[`${S}codeRepository`] ?? []).map((t) => t.value),
        ...(s.props[`${S}url`] ?? []).map((t) => t.value),
      ];
      const version = s.props[`${S}version`]?.[0]?.value ?? null;
      const links = deriveNotebookLinks({ urls, types: s.types, version, label });
      totalBinderLinks += links.filter((l) => l.provider === 'binder').length;
    }
  }

  // Every JDH article has at least one notebook/code repository that yields a Binder launch link
  assert.ok(totalBinderLinks >= 4, `expected >= 4 Binder links across 4 JDH cases, got ${totalBinderLinks}`);

  const comparison = compareAcrossProjects(projects, allRows, { minProjects: 2 });
  const pandas = comparison.groups.find((g) => g.canonicalUrl?.includes('pandas.pydata.org'));
  assert.ok(pandas, 'pandas should be detected as shared across JDH projects');
  assert.equal(pandas.projectCount, 3, 'pandas is used in 3 JDH cases');
  assert.equal(pandas.matchBasis, 'url');
  assert.ok(
    pandas.occurrences.every((o) => o.activities.length > 0 && o.findings.length > 0),
    'every pandas occurrence should trace to activities and findings'
  );

  const matplotlib = comparison.groups.find((g) => g.canonicalUrl?.includes('matplotlib.org'));
  assert.ok(matplotlib, 'Matplotlib should be detected as shared across JDH projects (including Matplotlib + pandas via URL)');
  assert.equal(matplotlib.projectCount, 3, 'Matplotlib URL is shared across 3 JDH cases');

  // Query filter works on JDH data
  const qRes = compareAcrossProjects(projects, allRows, { q: 'matplotlib', minProjects: 2 });
  assert.equal(qRes.totalGroups, 1);
  assert.equal(qRes.groups[0].key, matplotlib.key);

  // Category filter works
  const swOnly = compareAcrossProjects(projects, allRows, { category: 'software', minProjects: 2 });
  assert.ok(swOnly.groups.length >= 2);
  assert.ok(swOnly.groups.every((g) => g.category === 'software'));
});

console.log(`test-cross-project: ${passed} tests passed`);
