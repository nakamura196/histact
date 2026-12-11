'use client';

import { ReactNode } from 'react';

interface NoStrictModeProviderProps {
  children: ReactNode;
}

// This provider intentionally does NOT wrap children in React.StrictMode
// Used for third-party components that have legacy lifecycle warnings
export default function NoStrictModeProvider({ children }: NoStrictModeProviderProps) {
  return <>{children}</>;
}