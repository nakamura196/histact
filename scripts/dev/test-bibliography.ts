/**
 * Tests for src/lib/bibliography (DOI / ISBN → 書誌情報).
 *
 *   npx tsx scripts/dev/test-bibliography.ts          # offline: parsing and tidying only
 *   npx tsx scripts/dev/test-bibliography.ts --live   # also asks doi.org, JaLC, NDL, Open Library (reads only)
 *
 * The live part prints a table of what each service returns (the comparison
 * in docs/design/architecture.md「書誌情報の自動入力」). It is not run in CI.
 */
import assert from 'node:assert/strict';
import { dateFromParts, parseDoi, parseIdentifier, parseIsbn, readingToHiragana, tidyName } from '../../src/lib/bibliography';
import { fromJalc, lookup, ndlDate } from '../../src/lib/bibliography/lookup';

let n = 0;
const ok = (name: string, f: () => void) => {
  f();
  n++;
  console.log(`ok - ${name}`);
};

ok('DOI forms', () => {
  assert.equal(parseDoi('10.1038/nature12373'), '10.1038/nature12373');
  assert.equal(parseDoi('https://doi.org/10.1038/nature12373'), '10.1038/nature12373');
  assert.equal(parseDoi('doi:10.1038/nature12373'), '10.1038/nature12373');
  assert.equal(parseDoi('http://dx.doi.org/10.5281%2Fzenodo.3242074'), '10.5281/zenodo.3242074');
  assert.equal(parseDoi('１０.１０３８/nature12373'), '10.1038/nature12373');
  assert.equal(parseDoi('nature12373'), null);
});

ok('ISBN forms and check digits', () => {
  assert.equal(parseIsbn('978-4-00-431835-4'), '9784004318354');
  assert.equal(parseIsbn('ISBN 4-00-431835-1'), '9784004318354'); // ISBN-10 → 13
  assert.equal(parseIsbn('4004318350'), null); // wrong check digit
  assert.equal(parseIsbn('0262535629'), '9780262535625');
  assert.equal(parseIsbn('9784004318355'), null);
  assert.deepEqual(parseIdentifier(' 978-4-00-431835-4 '), { type: 'isbn', value: '9784004318354' });
  assert.deepEqual(parseIdentifier('10.20676/00000353'), { type: 'doi', value: '10.20676/00000353' });
  assert.equal(parseIdentifier('宗門人別改帳'), null);
});

ok('names, readings, dates', () => {
  assert.equal(tidyName(' 佐口, 卓, 1923-2000'), '佐口 卓');
  assert.equal(tidyName('金, 凡性'), '金 凡性');
  assert.equal(tidyName('Kucsko, G.'), 'Kucsko, G.');
  assert.equal(readingToHiragana('シガイセン ノ シャカイシ'), 'しがいせんのしゃかいし');
  assert.equal(dateFromParts([[2013, 7, 31]]), '2013-07-31');
  assert.equal(dateFromParts([[1966]]), '1966');
  assert.equal(dateFromParts([[2019, 11]]), '2019-11');
  assert.equal(ndlDate('2020.5'), '2020-05');
  assert.equal(ndlDate('c2016'), '2016');
});

ok('JaLC: English names next to untagged Japanese ones are dropped', () => {
  // 情報処理学会論文誌 10.20729/00232297 as JaLC returns it (2026-11-01)
  const b = fromJalc('10.20729/00232297', {
    content_type: 'JA',
    creator_list: [
      { names: [{ last_name: '劉', first_name: '冠偉' }] },
      { names: [{ last_name: '中村', first_name: '覚' }] },
      { names: [{ lang: 'en', last_name: 'Guanwei', first_name: 'Liu' }] },
      { names: [{ lang: 'en', last_name: 'Satoru', first_name: 'Nakamura' }] },
    ],
  });
  assert.deepEqual(b.authors, ['劉 冠偉', '中村 覚']);
  // English-only lists stay as they are
  const e = fromJalc('10.x/y', { creator_list: [{ names: [{ lang: 'en', last_name: 'Ogawa', first_name: 'Jun' }] }] });
  assert.deepEqual(e.authors, ['Ogawa, Jun']);
});

console.log(`# ${n} offline groups passed`);

if (process.argv.includes('--live')) {
  // Mostly the author's own works (https://nakamura196.github.io/publications/);
  // the last two are others', for kinds the list has none of.
  const samples = [
    ['Crossref 論文（jTEI）', '10.4000/jtei.4403'],
    ['Crossref 章（Springer LNCS）', '10.1007/978-3-031-21756-2_20'],
    ['Crossref 会議（IEEE）', '10.23919/PNC63053.2024.10697359'],
    ['Crossref 論文（情報知識学会誌）', '10.2964/jsik_2022_041'],
    ['JaLC 論文（デジタルアーカイブ学会誌）', '10.24506/jsda.4.4_348'],
    ['JaLC 論文（情報処理学会論文誌）', '10.20729/00232297'],
    ['JaLC 論文（機関リポジトリ）', '10.15083/00079645'],
    ['KISTI 会議（DCMI）', '10.23106/dcmi.952467360'],
    ['DataCite（Zenodo）', '10.5281/zenodo.8107411'],
    ['ISBN 和書（NDL）', '9784585303046'],
    ['ISBN 和書（NDL）', '9784909658128'],
    ['ISBN 洋書（Springer）', '9783031217562'],
    ['JaLC 研究データ（他者）', '10.20676/00000353'],
    ['ISBN 洋書（Open Library、他者）', '9780262535625'],
  ];
  (async () => {
    for (const [name, raw] of samples) {
      const id = parseIdentifier(raw)!;
      try {
        const b = await lookup(id);
        const filled = (['authors', 'issued', 'containerTitle', 'publisher', 'volume', 'issue', 'pages', 'titleReading'] as const).filter((k) =>
          Array.isArray(b[k]) ? (b[k] as string[]).length : b[k]
        );
        console.log(`| ${name} | ${raw} | ${b.source} | ${b.kind} | ${b.title.slice(0, 30)} | ${b.authors.length} | ${b.issued ?? '—'} | ${filled.join(', ')} |`);
      } catch (e) {
        console.log(`| ${name} | ${raw} | ERROR ${(e as Error).message} |`);
      }
    }
  })();
}
