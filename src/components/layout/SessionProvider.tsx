'use client';

import { SessionProvider as SessionContextProvider } from '@/lib/session-client';
import { ReactNode } from 'react';

export function SessionProvider({ children }: { children: ReactNode }) {
  return <SessionContextProvider>{children}</SessionContextProvider>;
}
