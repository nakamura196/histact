'use client';

import { useParams } from '@/lib/navigation';
import ResourceHistory from '@/components/resources/ResourceHistory';

export default function Page() {
  const { id, resourceId } = useParams<{ id: string; resourceId: string }>();
  return <ResourceHistory key={resourceId} projectId={id} resourceId={resourceId} />;
}
