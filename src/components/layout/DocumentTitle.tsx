'use client';

import { useEffect } from 'react';

/**
 * Sets document.title (the SPA has no server rendering, so pages set it here).
 */
export default function DocumentTitle({ title }: { title: string }) {
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} | HistAct`;
    return () => {
      document.title = previous;
    };
  }, [title]);
  return null;
}
