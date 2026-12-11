/**
 * Parse Turtle / N-Triples text with Japanese error messages. Runs in the
 * browser (import page, lazy chunk) and in the CLI; the API receives the
 * parsed subjects as JSON batches (POST /api/projects/{id}/rdf/import).
 */
import { parseTurtle } from '@/lib/rdf/turtle';
import type { ParsedSubject } from '@/lib/rdf/serialize';

export class RdfParseError extends Error {
  constructor(
    message: string,
    public line: number | null
  ) {
    super(message);
  }
}

/**
 * Parse Turtle / N-Triples (N-Triples is a subset of Turtle). Throws
 * RdfParseError with a Japanese message and the line number when known.
 */
export function parseRdfText(text: string, baseIRI: string): ParsedSubject[] {
  const head = text.trimStart().slice(0, 200);
  if (head.startsWith('<?xml') || /<rdf:RDF[\s>]/.test(head)) {
    throw new RdfParseError('RDF/XML には対応していません。Turtle (.ttl) または N-Triples (.nt) に変換してください', null);
  }
  if (head.startsWith('{')) {
    throw new RdfParseError('JSON-LD のインポートには対応していません。Turtle (.ttl) または N-Triples (.nt) を指定してください', null);
  }
  try {
    return parseTurtle(text, baseIRI);
  } catch (err) {
    const ctx = (err as { context?: { line?: number } }).context;
    const line = typeof ctx?.line === 'number' ? ctx.line : null;
    const raw = err instanceof Error ? err.message : String(err);
    const detail = raw
      .replace(/^Unexpected "(.*)" on line \d+\.?$/, '予期しない記述 "$1"')
      .replace(/^Undefined prefix "(.*)" on line \d+\.?$/, '未定義のプレフィックス "$1"')
      .replace(/ on line \d+\.?$/, '');
    const where = line ? `${line} 行目` : '位置不明';
    throw new RdfParseError(`RDF の構文エラー（${where}）: ${detail}`, line);
  }
}
