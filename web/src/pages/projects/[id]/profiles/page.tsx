'use client';

import { Suspense } from 'react';
import { useParams } from '@/lib/navigation';
import ProfileList from '@/components/profiles/ProfileList';

export default function ProfilesPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <Suspense>
      <ProfileList projectId={id} />
    </Suspense>
  );
}
