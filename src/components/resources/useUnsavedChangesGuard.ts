'use client';

import { useCallback, useEffect } from 'react';
import { useTranslations } from 'use-intl';
import { isLeavingForSignIn } from './forms/draft';

/**
 * Warns before closing/reloading the tab while `dirty`. In-app links cannot be
 * intercepted by the App Router, so links rendered by the form call `confirmLeave`.
 */
export function useUnsavedChangesGuard(dirty: boolean) {
  const MESSAGE = useTranslations('FormsCommon')('leaveConfirm');
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      // Signing in again: the input was saved as a draft and comes back afterwards.
      if (isLeavingForSignIn()) return;
      e.preventDefault();
      e.returnValue = MESSAGE;
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, MESSAGE]);

  return useCallback(
    (e?: { preventDefault: () => void }) => {
      if (dirty && !window.confirm(MESSAGE)) {
        e?.preventDefault();
        return false;
      }
      return true;
    },
    [dirty, MESSAGE]
  );
}
