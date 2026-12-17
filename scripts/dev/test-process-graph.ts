/**
 * Unit tests for the whole-project Process Overview Graph layout & provenance traversal.
 *
 *   npx tsx scripts/dev/test-process-graph.ts
 */
import assert from 'node:assert/strict';
import { NS } from '../../src/lib/rdf/terms';
import type { NetworkEdge, NetworkNode } from '../../src/lib/store/queries';
import { buildProcessGraph, flowDirectionOfEdge, traceFlowNeighborhood } from '../../src/lib/graph/process-graph';

const H = NS.hisrepo;
const P = NS.prov;
const S = NS.schema;

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
}

test('Empty and single-node graphs do not crash or produce NaN', () => {
  const empty = buildProcessGraph([], []);
  assert.equal(empty.nodes.length, 0);
  assert.equal(empty.edges.length, 0);
  assert.equal(empty.width, 0);

  const single = buildProcessGraph(
    [{ id: 'urn:a', resourceId: '1', kind: 'activity', types: [`${H}Problematizing`], typeLabel: '問いを立てる', label: 'RQ1' }],
    []
  );
  assert.equal(single.nodes.length, 1);
  assert.equal(single.lanes.length, 1);
  assert.equal(single.lanes[0].key, 'problematizing');
  assert.ok(Number.isFinite(single.width) && single.width > 0);
  assert.ok(Number.isFinite(single.height) && single.height > 0);
});

test('Full research pipeline lays out left-to-right across lanes with correct flow edges', () => {
  const nodes: NetworkNode[] = [
    { id: 'urn:src', resourceId: '1', kind: 'entity', types: [`${H}PrimarySource`], typeLabel: '一次史料', label: 'Latin inscriptions' },
    { id: 'urn:cited', resourceId: '2', kind: 'entity', types: [`${H}SecondarySource`], typeLabel: '二次文献', label: 'MacMullen 1982' },
    { id: 'urn:rq-act', resourceId: '3', kind: 'activity', types: [`${H}Problematizing`], typeLabel: '問いを立てる', label: 'Formulate RQ' },
    { id: 'urn:q', resourceId: '4', kind: 'entity', types: [`${H}Question`], typeLabel: '問い', label: 'Why epigraphic habit?' },
    { id: 'urn:col', resourceId: '5', kind: 'activity', types: [`${H}Collecting`], typeLabel: '収集', label: 'Fetch EDH' },
    { id: 'urn:ext', resourceId: '6', kind: 'activity', types: [`${H}Extracting`], typeLabel: '分析', label: 'Run notebook' },
    { id: 'urn:nb', resourceId: '7', kind: 'entity', types: [`${S}SoftwareSourceCode`], typeLabel: 'スクリプト', label: 'article.ipynb' },
    { id: 'urn:int', resourceId: '8', kind: 'activity', types: [`${H}Interpreting`], typeLabel: '解釈', label: 'Interpret trends' },
    { id: 'urn:find', resourceId: '9', kind: 'entity', types: [`${H}HistoricalKnowledge`], typeLabel: '知見', label: '2nd c. peak' },
    { id: 'urn:desc', resourceId: '10', kind: 'entity', types: [`${H}HistoricalDescription`], typeLabel: '叙述', label: 'Conclusion' },
    { id: 'urn:person', resourceId: '11', kind: 'agent', types: [`${P}Person`], typeLabel: '人物', label: 'Researcher A' },
  ];
  const edges: NetworkEdge[] = [
    { id: 'e1', source: 'urn:rq-act', target: 'urn:cited', predicate: `${H}citing`, label: 'citing', stated: [`${H}citing`] },
    { id: 'e2', source: 'urn:q', target: 'urn:rq-act', predicate: `${P}wasGeneratedBy`, label: 'wasGeneratedBy', stated: [`${P}generated`] },
    { id: 'e3', source: 'urn:col', target: 'urn:src', predicate: `${P}used`, label: 'used', stated: [`${P}used`] },
    { id: 'e4', source: 'urn:ext', target: 'urn:nb', predicate: `${P}used`, label: 'used', stated: [`${P}used`] },
    { id: 'e5', source: 'urn:find', target: 'urn:int', predicate: `${P}wasGeneratedBy`, label: 'wasGeneratedBy', stated: [`${P}generated`] },
    { id: 'e6', source: 'urn:desc', target: 'urn:find', predicate: `${P}wasDerivedFrom`, label: 'wasDerivedFrom', stated: [`${P}wasDerivedFrom`] },
    { id: 'e7', source: 'urn:desc', target: 'urn:q', predicate: `${H}satisfies`, label: 'satisfies', stated: [`${H}satisfies`] },
    { id: 'e8', source: 'urn:ext', target: 'urn:person', predicate: `${P}wasAssociatedWith`, label: 'wasAssociatedWith', stated: [`${P}wasAssociatedWith`] },
  ];

  const layout = buildProcessGraph(nodes, edges, { showCited: true, showAgents: true });
  assert.deepEqual(
    layout.lanes.map((l) => l.key),
    ['sources', 'problematizing', 'collecting', 'extracting', 'interpreting', 'narrating', 'agents']
  );
  assert.equal(layout.nodes.length, 11);
  assert.equal(layout.edges.length, 8);

  // Hiding cited works and agents removes them and reports counts
  const filtered = buildProcessGraph(nodes, edges, { showCited: false, showAgents: false });
  assert.equal(filtered.hiddenCitedCount, 1);
  assert.equal(filtered.hiddenAgentCount, 1);
  assert.equal(filtered.nodes.length, 9);
});

test('flowDirectionOfEdge flips PROV/HisRePO input predicates to left-to-right flow', () => {
  assert.deepEqual(
    flowDirectionOfEdge({ source: 'act', target: 'data', predicate: `${P}used` }),
    { from: 'data', to: 'act' }
  );
  assert.deepEqual(
    flowDirectionOfEdge({ source: 'fig', target: 'act', predicate: `${P}wasGeneratedBy` }),
    { from: 'act', to: 'fig' }
  );
  assert.deepEqual(
    flowDirectionOfEdge({ source: 'desc', target: 'q', predicate: `${H}satisfies` }),
    { from: 'q', to: 'desc' }
  );
});

test('traceFlowNeighborhood computes transitive upstream/downstream and handles cycles safely', () => {
  const edges = [
    { from: 'a', to: 'b' },
    { from: 'b', to: 'c' },
    { from: 'c', to: 'd' },
    { from: 'd', to: 'b' }, // cycle!
  ];
  const { upstream, downstream } = traceFlowNeighborhood(edges, 'c');
  assert.deepEqual([...upstream].sort(), ['a', 'b', 'd']);
  assert.deepEqual([...downstream].sort(), ['b', 'd']);
});

console.log(`test-process-graph: ${passed} tests passed`);
