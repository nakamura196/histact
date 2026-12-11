'use client';

import { useParams } from '@/lib/navigation';
import ResourceDetail from '@/components/resources/ResourceDetail';

export default function Page() {
  const { id, resourceId } = useParams<{ id: string; resourceId: string }>();
  return <ResourceDetail key={resourceId} projectId={id} resourceId={resourceId} kind="entity" />;
}
