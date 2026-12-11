/**
 * npm run ontology:build   — regenerate src/lib/ontology/generated.ts from ontology/*.ttl
 * npm run ontology:check   — fail when generated.ts is stale or the overlay has errors (CI)
 *
 * Reads:  ontology/HisRePO.ttl, ontology/HisRePO.source.json, ontology/proposals/*.ttl, ontology/histact-overlay.ttl
 * Writes: src/lib/ontology/generated.ts (build only)
 * See docs/ontology/README.md.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { GENERATED_FILE, ROOT, buildModel, readInputs, renderGenerated } from './lib';

export function runBuild(opts: { check?: boolean; quiet?: boolean; hisrepoText?: string } = {}): { ok: boolean; errors: string[]; warnings: string[]; changed: boolean } {
  const model = buildModel(readInputs({ hisrepoText: opts.hisrepoText }));
  const log = (s: string) => { if (!opts.quiet) console.log(s); };
  for (const w of model.warnings) log(`注意: ${w}`);
  for (const e of model.errors) console.error(`エラー: ${e}`);
  if (model.errors.length) return { ok: false, errors: model.errors, warnings: model.warnings, changed: false };

  const text = renderGenerated(model);
  const current = existsSync(GENERATED_FILE) ? readFileSync(GENERATED_FILE, 'utf8') : '';
  const changed = current !== text;
  const rel = path.relative(ROOT, GENERATED_FILE);
  if (opts.check) {
    if (changed) console.error(`エラー: ${rel} が ontology/*.ttl と合っていません。npm run ontology:build を実行してコミットしてください`);
    else log(`${rel} は最新です（クラス ${model.classes.length}、属性 ${model.properties.length}）`);
    return { ok: !changed, errors: model.errors, warnings: model.warnings, changed };
  }
  if (changed) writeFileSync(GENERATED_FILE, text);
  log(`${changed ? '更新しました' : '変更なし'}: ${rel}（クラス ${model.classes.length}、属性 ${model.properties.length}）`);
  return { ok: true, errors: [], warnings: model.warnings, changed };
}

if (require.main === module) {
  const result = runBuild({ check: process.argv.includes('--check') });
  process.exit(result.ok ? 0 : 1);
}
