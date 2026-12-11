'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from '@/lib/navigation';
import { useSession } from '@/lib/session-client';
import ProjectNav from '@/components/layout/ProjectNav';
import {
  ProjectAccessContext,
  ProjectAccessGate,
  projectAccessFromResponse,
  type ProjectAccessState,
} from '@/components/layout/ProjectAccess';

/**
 * Asks the API once whether the caller may see this project (public on
 * GakuNin RDM, or a member of it) before rendering any project page. Pages
 * below read the answer with useProjectAccess(); when access is denied they
 * are not rendered at all, so no data request is made and nothing is shown.
 */
export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const params = useParams();
  const { status } = useSession();
  const projectId = params.id as string;
  // The answer is kept with the project id it belongs to, so switching projects never shows the previous one.
  const [answer, setAnswer] = useState<{ projectId: string; state: ProjectAccessState } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setAnswer(null);
    setAttempt((n) => n + 1);
  }, []);
  const access: ProjectAccessState = answer?.projectId === projectId ? answer.state : { status: 'checking' };

  useEffect(() => {
    if (status === 'loading') return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/projects/${projectId}`, { cache: 'no-store' });
        const next = await projectAccessFromResponse(res);
        if (!cancelled) setAnswer({ projectId, state: next });
      } catch (err) {
        console.error('プロジェクト情報取得エラー:', err);
        if (!cancelled) setAnswer({ projectId, state: { status: 'unavailable', message: null } });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, status, attempt]);

  const title = access.status === 'ok' ? (access.project?.attributes?.title ?? null) : null;

  return (
    <ProjectAccessContext.Provider value={access}>
      <div className="flex flex-col min-h-screen">
        {access.status === 'ok' && <ProjectNav projectId={projectId} title={title} />}
        <main className="flex-grow">{access.status === 'ok' ? children : <ProjectAccessGate state={access} onRetry={retry} />}</main>
      </div>
    </ProjectAccessContext.Provider>
  );
}
