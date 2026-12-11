import type { Props } from '@/lib/rdf/terms';
import type { SerializedResource } from '@/lib/store/http';

/** Shape of `resource` returned by /api/projects/[id]/resources*. */
export type ApiResource = SerializedResource;

export type EditableKind = 'activity' | 'entity' | 'agent';

/** Item of GET /api/projects/[id]/resources/[resourceId]/revisions. */
export type ApiRevision = {
  version: number;
  types: string[];
  props: Props;
  deleted: boolean;
  userId: string | null;
  createdAt: string;
};

export type FieldError = { path: string; message: string };

/** Error body of the shared resources API. */
export type ApiErrorBody = { error?: string; fieldErrors?: FieldError[]; currentVersion?: number };
