'use client';

import { Suspense } from 'react';
import { useParams } from '@/lib/navigation';
import { InstanceListView } from '@/components/projects/browse/InstanceListView';
import { SkeletonList } from '@/components/projects/browse/shared';

export default function ActivityTypeInstancesPage() {
  const params = useParams();
  return (
    <Suspense fallback={<div className="container mx-auto px-4 py-8"><SkeletonList rows={4} className="h-32" /></div>}>
      <InstanceListView projectId={params.id as string} kind="activity" type={params.type as string} />
    </Suspense>
  );
}
