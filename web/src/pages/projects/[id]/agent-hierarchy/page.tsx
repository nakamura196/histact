'use client';

import { useParams } from '@/lib/navigation';
import { ClassHierarchyView } from '@/components/projects/browse/ClassHierarchyView';

export default function AgentHierarchyPage() {
  const params = useParams();
  return <ClassHierarchyView projectId={params.id as string} kind="agent" />;
}
