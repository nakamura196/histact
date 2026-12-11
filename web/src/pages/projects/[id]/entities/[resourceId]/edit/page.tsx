'use client';

import { useParams } from '@/lib/navigation';
import ResourceEditor from '@/components/resources/ResourceEditor';

export default function Page() {
  const { id, resourceId } = useParams<{ id: string; resourceId: string }>();
  return <ResourceEditor key={resourceId} projectId={id} resourceId={resourceId} kind="entity" />;
}
