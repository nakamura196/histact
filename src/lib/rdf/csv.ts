/**
 * CSV export: one row per research record (activity / entity / agent), UTF-8
 * with BOM so Excel opens Japanese correctly. Columns (ja): 種類, タイトル, 説明,
 * 開始日, 終了日, 関わった人, 場所, 使った史料, できた成果, 固有番号. Links are
 * written as the linked record's title; several values are joined with "; ".
 *
 * Pure: the API (GET …/rdf/export?format=csv), the browser export page (from
 * paged JSON) and the CLI build the same file from the same rows.
 */
import { compareDates } from '@/lib/dates';
import { NS, firstValue, localName, type Props } from '@/lib/rdf/terms';
import { classLabel, predicateLabel, type Locale } from '@/lib/ui/glossary';

/** Every live resource of the project (labels of linked non-record resources are needed too). */
export type CsvInput = { uri: string; kind: string; types: string[]; props: Props };

const P = (n: string) => NS.prov + n;
const KIND_ORDER: Record<string, number> = { activity: 0, entity: 1, agent: 2 };

export function buildCsv(all: CsvInput[], locale: Locale): { csv: string; records: number } {
  const labelOf = (props: Props) => firstValue(props, `${NS.rdfs}label`)?.trim() || firstValue(props, `${NS.schema}name`);
  const labels = new Map(all.map((r) => [r.uri, labelOf(r.props)]));
  const rows = all.filter((r) => r.kind in KIND_ORDER);
  const join = (props: Props, predicate: string) =>
    (props[predicate] ?? []).map((t) => (t.type === 'uri' ? labels.get(t.value) || t.value : t.value)).join('; ');
  const title = (r: CsvInput) => labelOf(r.props) || localName(r.uri);
  const started = (r: CsvInput) => firstValue(r.props, P('startedAtTime'));
  const ended = (r: CsvInput) => firstValue(r.props, P('endedAtTime'));

  const columns: Array<[string, (r: CsvInput) => string]> = [
    [locale === 'ja' ? '種類' : 'Kind', (r) => r.types.map((t) => classLabel(t, locale)).join('; ')],
    [predicateLabel(`${NS.rdfs}label`, locale), title],
    [predicateLabel(`${NS.schema}description`, locale), (r) => join(r.props, `${NS.schema}description`) || join(r.props, `${NS.rdfs}comment`)],
    [predicateLabel(P('startedAtTime'), locale), (r) => started(r) ?? ''],
    [predicateLabel(P('endedAtTime'), locale), (r) => ended(r) ?? ''],
    [predicateLabel(P('wasAssociatedWith'), locale), (r) => join(r.props, P('wasAssociatedWith'))],
    [predicateLabel(P('atLocation'), locale), (r) => join(r.props, P('atLocation'))],
    [predicateLabel(P('used'), locale), (r) => join(r.props, P('used'))],
    [predicateLabel(P('generated'), locale), (r) => join(r.props, P('generated'))],
    [locale === 'ja' ? '固有番号' : 'Identifier', (r) => r.uri],
  ];

  rows.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || compareDates(started(a), started(b)) || title(a).localeCompare(title(b), 'ja'));
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [columns.map(([h]) => cell(h)).join(','), ...rows.map((r) => columns.map(([, f]) => cell(f(r))).join(','))];
  return { csv: `﻿${lines.join('\r\n')}\r\n`, records: rows.length };
}
