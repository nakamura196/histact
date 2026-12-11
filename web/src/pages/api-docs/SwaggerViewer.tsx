'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'use-intl';
import 'swagger-ui-react/swagger-ui.css';

/**
 * Swagger UI mounted from its self-contained bundle (aliased as `swagger-ui-standalone`
 * in web/vite.config.ts; see the comment there for why not swagger-ui-react).
 * Loaded in the browser only: it touches window at import time.
 */
export default function SwaggerViewer({ url }: { url: string }) {
  const t = useTranslations('ApiDocsPage');
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let cancelled = false;
    import('swagger-ui-standalone')
      .then((mod) => {
        if (cancelled) return;
        const SwaggerUI = mod.default;
        SwaggerUI({ domNode: node, url, docExpansion: 'list', defaultModelsExpandDepth: 0, tryItOutEnabled: false, persistAuthorization: true });
        setState('ready');
      })
      .catch((err) => {
        console.warn('Swagger UI failed to load', err);
        if (!cancelled) setState('error');
      });
    return () => {
      cancelled = true;
      node.innerHTML = '';
    };
  }, [url]);

  return (
    // Swagger UI ships light-only styles; keep it on a white panel in dark mode.
    <div className="rounded-lg bg-white p-2 text-gray-900 overflow-x-auto">
      {state === 'loading' && <p className="text-sm text-gray-700">{t('loading')}</p>}
      {state === 'error' && (
        <p className="text-sm text-gray-700">
          {t('loadFailed')} <a href={url} className="text-blue-700 underline">{url}</a>
        </p>
      )}
      <div ref={ref} />
    </div>
  );
}
