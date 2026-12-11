'use client';

import { useParams } from '@/lib/navigation';
import ResourceEditor from '@/components/resources/ResourceEditor';

export default function Page() {
  const { id, activityId } = useParams<{ id: string; activityId: string }>();
  return <ResourceEditor key={activityId} projectId={id} resourceId={activityId} kind="activity" />;
}
