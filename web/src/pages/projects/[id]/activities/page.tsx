'use client';

import { useParams } from '@/lib/navigation';
import ResourceList from '@/components/resources/ResourceList';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <ResourceList projectId={id} kind="activity" />;
}
