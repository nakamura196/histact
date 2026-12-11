'use client';

/**
 * Preview of the input form a profile produces, rendered with the real form
 * components (ResourceFields). This file is the thin adapter between the editor's
 * rows and ResourceFields' props: if those props change, adjust only here.
 */
import { useMemo, useState } from 'react';
import ResourceFields from '@/components/resources/ResourceFields';
import type { ResourceIndex } from '@/components/resources/lib/api';
import { buildFields, emptyRows, type FormRows } from '@/components/resources/lib/fields';
import type { EditableKind } from '@/components/resources/lib/types';
import type { EditablePropertyShape } from './shared';

export type PreviewField = {
  key: string;
  /** '' while the predicate is still to be assigned on save. */
  path: string;
  name: string;
  description: string;
  datatype: string | null;
  nodeKind: string | null;
  class: string;
  minCount: number | null;
  maxCount: number | null;
  singleLine?: boolean | null;
  in?: string[];
};

const EMPTY_INDEX: ResourceIndex = { all: [], byUri: new Map(), loading: false };

export default function FormPreview({
  projectId,
  label,
  targetClass,
  kind,
  fields,
}: {
  projectId: string;
  label: string;
  targetClass: string;
  kind: EditableKind;
  fields: PreviewField[];
}) {
  const profile = useMemo(
    () => ({
      uri: 'urn:histact:preview',
      label,
      targetClass,
      properties: fields.map(
        (f, order): EditablePropertyShape => ({
          uri: `urn:histact:preview:${f.key}`,
          // Fields are keyed by predicate: give not-yet-assigned ones a unique placeholder.
          path: f.path || `urn:histact:preview:path:${f.key}`,
          name: f.name || '—',
          description: f.description || null,
          datatype: f.datatype,
          nodeKind: f.nodeKind,
          class: f.class || null,
          minCount: f.minCount,
          maxCount: f.maxCount,
          order,
          singleLine: f.singleLine ?? null,
          ...(f.in ? { in: f.in } : {}),
        })
      ),
    }),
    [fields, label, targetClass]
  );
  const defs = useMemo(() => buildFields(profile, kind), [profile, kind]);
  const [rows, setRows] = useState<FormRows>({});
  const current = useMemo(() => ({ ...emptyRows(defs), ...rows }), [defs, rows]);

  return (
    <div className="pointer-events-auto">
      <ResourceFields projectId={projectId} profile={profile} fields={defs} rows={current} onChange={setRows} errors={[]} index={EMPTY_INDEX} />
    </div>
  );
}
