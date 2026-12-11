'use client';

import { useParams } from '@/lib/navigation';
import ResourceDetail from '@/components/resources/ResourceDetail';

export default function Page() {
  const { id, activityId } = useParams<{ id: string; activityId: string }>();
  return <ResourceDetail key={activityId} projectId={id} resourceId={activityId} kind="activity" />;
}
