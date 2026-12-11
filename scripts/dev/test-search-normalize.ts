/**
 * Tests for search folding (U-35): width / case (NFKC), hiragana ⇄ katakana, small kana,
 * the long-vowel mark, snippets, and — when a local DB is given — that the SQL folding
 * agrees with the JS one and that searchResources finds readings and gaps.
 *
 *   npx tsx scripts/dev/test-search-normalize.ts                     (pure part only)
 *   DATABASE_URL=postgresql://hisrepo:hisrepo@127.0.0.1:54329/hisrepo npx tsx scripts/dev/test-search-normalize.ts
 */
import assert from 'node:assert/strict';
import { foldForSearch, hasKana, isKanaOnly } from '../../src/lib/search/fold';

const same = (a: string, b: string) => assert.equal(foldForSearch(a), foldForSearch(b), `${a} = ${b}`);
const differ = (a: string, b: string) => assert.notEqual(foldForSearch(a), foldForSearch(b), `${a} ≠ ${b}`);

// NFKC / case
same('ＡＢＣ', 'abc');
same('ｼｭｳﾓﾝ', 'しゅうもん');
same('ｶﾞ', 'が');
same('①', '1');
// hiragana ⇄ katakana, small kana
same('シュウモン', 'しゅうもん');
same('しよう', 'ショウ');
same('ヰ', 'い');
same('ゑ', 'え');
same('ヽ', 'ゝ');
// long vowel
same('トーキョー', 'とうきょう');
same('ケーザイ', 'けいざい');
same('カード', 'かあど');
same('ルール', 'るうる');
same('ビール', 'びいる');
assert.equal(foldForSearch('一ー'), '一ー', 'ー after a non-kana stays');
assert.equal(foldForSearch('カーー'), 'かあー', 'a second ー stays (SQL does the same)');
differ('おおさか', 'オーサカ'); // documented limit
differ('はし', 'はじ'); // voiced marks are kept
// kanji untouched; one unit in, one unit out
assert.equal(foldForSearch('宗門人別改帳'), '宗門人別改帳');
for (const s of ['シューモン・ニンベツ', 'ｶｰﾄﾞ', 'A村 宗門人別改帳（天保5年）', 'ヴァイオリン']) {
  assert.equal(foldForSearch(s).length, s.normalize('NFKC').length, `length kept: ${s}`);
}
assert.ok(hasKana('しゅうもん') && hasKana('ｼｭｳ') && hasKana('ー') && !hasKana('宗門') && !hasKana('abc'));
assert.ok(isKanaOnly('しりょう はなこ') && isKanaOnly('シュウモン') && !isKanaOnly('宗門') && !isKanaOnly('史料はなこ') && !isKanaOnly(' '));

async function withDb() {
  if (!process.env.DATABASE_URL?.includes('127.0.0.1')) {
    console.log('test-search-normalize: pure tests passed (set a local DATABASE_URL for the SQL part)');
    return;
  }
  const { prisma } = await import('../../src/lib/db');
  const { makeSnippet, searchFoldSql, searchResources } = await import('../../src/lib/store/search');
  const { parseTurtle } = await import('../../src/lib/rdf/turtle');
  const { ingestSubjects } = await import('../../src/lib/store/resources');
  const { Prisma } = await import('@prisma/client');

  // Snippets highlight the source characters (half-width, katakana, ー).
  assert.equal(makeSnippet('帳面 ｼｭｳﾓﾝ 改', 'しゅうもん').match, 'ｼｭｳﾓﾝ');
  assert.equal(makeSnippet('東京 トーキョー です', 'とうきょう').match, 'トーキョー');
  assert.equal(makeSnippet('ｶｰｰﾄﾞ', 'カーー').match, 'ｶｰｰ');

  const P = 'zzkananorm';
  try {
    await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: P } } });
    await prisma.resource.deleteMany({ where: { projectId: P } });
    await ingestSubjects(P, parseTurtle(`
      @prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> . @prefix schema: <http://schema.org/> .
      @prefix hisrepo: <https://github.com/HisRePOnto/HisRePOnto/blob/main/HisRePO.ttl#> . @prefix prov: <http://www.w3.org/ns/prov#> .
      <urn:x:src> a hisrepo:PrimarySource ; rdfs:label "A村 宗門人別改帳（天保5年）" ; schema:alternateName "えーむら しゅうもんにんべつあらためちょう" .
      <urn:x:hanako> a prov:Person ; rdfs:label "史料 花子" ; schema:alternateName "しりょう はなこ" .
      <urn:x:kata> a prov:Person ; rdfs:label "トーキョー・ｶﾞｲﾄﾞ" .
      <urn:x:lang> a prov:Location ; rdfs:label "架空寺" ; schema:description "かくうじ"@ja-Hrkt .
      <urn:x:noyomi> a hisrepo:PrimarySource ; rdfs:label "B村 宗門改帳" .
    `), 'tester');

    const find = async (q: string) => searchResources({ projectIds: [P], q, limit: 20, offset: 0 });
    const uris = (r: Awaited<ReturnType<typeof find>>) => r.hits.map((h) => h.uri).sort();

    for (const q of ['しゅうもん', 'シュウモン', 'ｼｭｳﾓﾝ', 'しゆうもん']) {
      const r = await find(q);
      assert.deepEqual(uris(r), ['urn:x:src'], q);
      assert.ok(r.hits[0].matchedBy.includes('reading'), `${q}: matched by reading`);
      assert.equal(r.hits[0].matches[0].reading, true);
      assert.equal(r.hits[0].matches[0].snippet.match, 'しゅうもん');
    }
    const hanako = await find('はなこ');
    assert.deepEqual(uris(hanako), ['urn:x:hanako']);
    assert.deepEqual(hanako.hits[0].matchedBy, ['reading']);
    assert.deepEqual(uris(await find('とうきょう')), ['urn:x:kata']);
    assert.deepEqual(uris(await find('がいど')), ['urn:x:kata']);
    const lang = await find('カクウジ');
    assert.deepEqual(uris(lang), ['urn:x:lang']);
    assert.equal(lang.hits[0].matches[0].reading, true, 'ja-Hrkt literal counts as a reading');
    // Kanji queries still work, and a label match outranks nothing else here.
    assert.deepEqual(uris(await find('宗門')), ['urn:x:noyomi', 'urn:x:src']);
    // Gaps: 人別帳 → 人別改帳 (loose), and a reading typed with gaps.
    const loose = await find('人別帳');
    assert.equal(loose.loose, true);
    assert.deepEqual(uris(loose), ['urn:x:src']);
    const looseKana = await find('しりょうはなこ');
    assert.equal(looseKana.loose, true);
    assert.deepEqual(uris(looseKana), ['urn:x:hanako']);
    // No reading: kana does not find kanji.
    assert.equal((await find('びーむら')).total, 0);

    // SQL vs JS on awkward strings.
    const samples = ['ｼｭｳﾓﾝ', 'トーキョー', 'カーード', 'ヴァイオリン', 'ヰヱヽヾ', 'ぁぃぅぇぉっゃゅょゎゕゖ', 'ＡＢＣ①', '一ー', 'ンー'];
    const rows = await prisma.$queryRaw<Array<{ s: string; f: string }>>`
      SELECT s, ${searchFoldSql(Prisma.sql`s`, true)} AS f FROM unnest(${samples}::text[]) AS s`;
    for (const r of rows) assert.equal(r.f, foldForSearch(r.s), `SQL fold of ${r.s}`);
    console.log('test-search-normalize: pure + SQL tests passed');
  } finally {
    await prisma.resourceRevision.deleteMany({ where: { resource: { projectId: P } } });
    await prisma.resource.deleteMany({ where: { projectId: P } });
    await prisma.project.deleteMany({ where: { id: P } });
    await prisma.$disconnect();
  }
}

withDb().catch((err) => {
  console.error(err);
  process.exit(1);
});
