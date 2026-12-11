'use client';

import { useParams } from '@/lib/navigation';
import ResourceCreator from '@/components/resources/ResourceCreator';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  return <ResourceCreator projectId={id} kind="activity" />;
}
