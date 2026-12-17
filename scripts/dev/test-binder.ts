/**
 * Unit tests for Binder / Colab notebook link derivation (src/lib/notebook/binder.ts).
 *
 *   npx tsx scripts/dev/test-binder.ts
 */
import assert from 'node:assert/strict';
import { NS } from '../../src/lib/rdf/terms';
import { deriveNotebookLinks, extractGitRef, extractNotebookPathHint } from '../../src/lib/notebook/binder';

const CODE = `${NS.schema}SoftwareSourceCode`;
const AGENT = `${NS.prov}SoftwareAgent`;
const SECONDARY = `${NS.hisrepo}SecondarySource`;

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
}

test('extractGitRef parses commit SHA from descriptive version', () => {
  assert.equal(extractGitRef('commit 559512d83cc0d27461936328b1bdd7e8ca7f823f'), '559512d83cc0d27461936328b1bdd7e8ca7f823f');
  assert.equal(extractGitRef('v0.3 (commit 4f2a9c1)'), '4f2a9c1');
  assert.equal(extractGitRef('v1.2.0'), 'v1.2.0');
  assert.equal(extractGitRef('sha256:46141e973ffd（実行したセル）'), '46141e973ffd');
  assert.equal(extractGitRef('version with spaces'), null);
  assert.equal(extractGitRef('../evil'), null);
  assert.equal(extractGitRef(null), null);
});

test('extractNotebookPathHint finds ipynb paths safely', () => {
  assert.equal(extractNotebookPathHint('digital-epigraphy-anon.ipynb (article notebook)'), 'digital-epigraphy-anon.ipynb');
  assert.equal(extractNotebookPathHint('scripts/analysis.ipynb'), 'scripts/analysis.ipynb');
  assert.equal(extractNotebookPathHint('../secret.ipynb'), null);
  assert.equal(extractNotebookPathHint('build_network.py'), null);
});

test('GitHub repo URL on SoftwareSourceCode produces Binder URL with commit and labpath', () => {
  const links = deriveNotebookLinks({
    urls: ['https://github.com/jdh-observer/jdh001-WBqfZzfi7nHK'],
    types: [CODE],
    version: 'commit 559512d83cc0d27461936328b1bdd7e8ca7f823f',
    label: 'digital-epigraphy-anon.ipynb (article notebook)',
  });
  assert.equal(links.length, 1);
  assert.equal(links[0].provider, 'binder');
  assert.equal(
    links[0].url,
    'https://mybinder.org/v2/gh/jdh-observer/jdh001-WBqfZzfi7nHK/559512d83cc0d27461936328b1bdd7e8ca7f823f?labpath=digital-epigraphy-anon.ipynb'
  );
  assert.equal(links[0].repo, 'jdh-observer/jdh001-WBqfZzfi7nHK');
  assert.equal(links[0].ref, '559512d83cc0d27461936328b1bdd7e8ca7f823f');
  assert.equal(links[0].notebookPath, 'digital-epigraphy-anon.ipynb');
});

test('GitHub repo URL without version defaults to HEAD', () => {
  const links = deriveNotebookLinks({
    urls: ['https://github.com/jdh-observer/P8zdchqNKjw3.git'],
    types: [CODE],
    label: 'article.ipynb (article notebook)',
  });
  assert.equal(links.length, 1);
  assert.equal(links[0].url, 'https://mybinder.org/v2/gh/jdh-observer/P8zdchqNKjw3/HEAD?labpath=article.ipynb');
});

test('GitHub .ipynb blob URL produces both Binder and Colab links even without SoftwareSourceCode type', () => {
  const links = deriveNotebookLinks({
    urls: ['https://github.com/jdh-observer/jdh001-WBqfZzfi7nHK/blob/main/scripts/digital-epigraphy-anon.ipynb'],
    types: [],
  });
  assert.equal(links.length, 2);
  assert.equal(links[0].provider, 'binder');
  assert.equal(
    links[0].url,
    'https://mybinder.org/v2/gh/jdh-observer/jdh001-WBqfZzfi7nHK/main?labpath=scripts%2Fdigital-epigraphy-anon.ipynb'
  );
  assert.equal(links[1].provider, 'colab');
  assert.equal(
    links[1].url,
    'https://colab.research.google.com/github/jdh-observer/jdh001-WBqfZzfi7nHK/blob/main/scripts/digital-epigraphy-anon.ipynb'
  );
});

test('GitHub tree URL on SoftwareSourceCode produces Binder urlpath', () => {
  const links = deriveNotebookLinks({
    urls: ['https://github.com/jdh-observer/P8zdchqNKjw3/tree/643587e88344c1b9eb203fde645a043baa4e6266/script'],
    types: [CODE],
  });
  assert.equal(links.length, 1);
  assert.equal(
    links[0].url,
    'https://mybinder.org/v2/gh/jdh-observer/P8zdchqNKjw3/643587e88344c1b9eb203fde645a043baa4e6266?urlpath=lab%2Ftree%2Fscript'
  );
});

test('GitHub repo URL on non-code resource (SoftwareAgent / SecondarySource) does NOT produce Binder link', () => {
  assert.equal(
    deriveNotebookLinks({ urls: ['https://github.com/mqAncientHistory/Lat-Epig'], types: [AGENT] }).length,
    0
  );
  assert.equal(
    deriveNotebookLinks({ urls: ['https://github.com/vierth/intertextualityjpm'], types: [SECONDARY] }).length,
    0
  );
});

test('Direct mybinder.org and Colab URLs are recognized and normalized to https', () => {
  const links = deriveNotebookLinks({
    urls: [
      'http://mybinder.org/v2/gh/org/repo/main?labpath=demo.ipynb',
      'https://colab.research.google.com/drive/1abcXYZ',
    ],
  });
  assert.equal(links.length, 2);
  assert.equal(links[0].provider, 'binder');
  assert.equal(links[0].url, 'https://mybinder.org/v2/gh/org/repo/main?labpath=demo.ipynb');
  assert.equal(links[1].provider, 'colab');
  assert.equal(links[1].url, 'https://colab.research.google.com/drive/1abcXYZ');
});

test('GitLab repo and blob URLs produce encoded Binder URLs', () => {
  const repoLinks = deriveNotebookLinks({
    urls: ['https://gitlab.com/dh-lab/hist-notebooks'],
    types: [CODE],
    version: 'v2.0',
  });
  assert.equal(repoLinks.length, 1);
  assert.equal(repoLinks[0].url, 'https://mybinder.org/v2/gl/dh-lab%2Fhist-notebooks/v2.0');

  const blobLinks = deriveNotebookLinks({
    urls: ['https://gitlab.com/dh-lab/hist-notebooks/-/blob/main/notebooks/map.ipynb'],
  });
  assert.equal(blobLinks.length, 1);
  assert.equal(blobLinks[0].url, 'https://mybinder.org/v2/gl/dh-lab%2Fhist-notebooks/main?labpath=notebooks%2Fmap.ipynb');
});

test('Zenodo DOI produces Binder link only for SoftwareSourceCode', () => {
  const codeLinks = deriveNotebookLinks({ urls: ['https://doi.org/10.5281/zenodo.4888168'], types: [CODE] });
  assert.equal(codeLinks.length, 1);
  assert.equal(codeLinks[0].url, 'https://mybinder.org/v2/zenodo/10.5281/zenodo.4888168/');

  const nonCode = deriveNotebookLinks({ urls: ['https://doi.org/10.5281/zenodo.4888168'], types: [SECONDARY] });
  assert.equal(nonCode.length, 0);
});

test('Unsafe or malformed URLs are rejected', () => {
  const links = deriveNotebookLinks({
    urls: [
      'javascript:alert(1)',
      'data:text/html,<script>',
      'not a url',
      'https://github.com/owner/repo/blob/main/../../etc/passwd.ipynb',
      'https://github.com/owner/repo/blob/../evil/a.ipynb',
    ],
    types: [CODE],
  });
  assert.equal(links.length, 0);
});

test('Duplicate URLs are deduplicated', () => {
  const links = deriveNotebookLinks({
    urls: [
      'https://github.com/jdh-observer/P8zdchqNKjw3',
      'https://github.com/jdh-observer/P8zdchqNKjw3',
    ],
    types: [CODE],
  });
  assert.equal(links.length, 1);
});

console.log(`test-binder: ${passed} tests passed`);
