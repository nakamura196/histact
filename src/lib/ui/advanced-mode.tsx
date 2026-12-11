'use client';

/**
 * 詳しい表示 (detailed view). Off by default: researcher screens hide internal
 * names (prov:used), identifiers (IRIs) and RDF counts. Turned on per browser.
 *
 *   const { advanced } = useAdvancedMode();
 *   {advanced && <code>{curie(path)}</code>}
 *   <Advanced>…only in detailed view…</Advanced>
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';

const STORAGE_KEY = 'histact.advancedView';

type Ctx = { advanced: boolean; setAdvanced: (value: boolean) => void };
const AdvancedModeContext = createContext<Ctx>({ advanced: false, setAdvanced: () => {} });

export function AdvancedModeProvider({ children }: { children: ReactNode }) {
  const [advanced, setState] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read the per-browser preference after hydration
      setState(window.localStorage.getItem(STORAGE_KEY) === '1');
    } catch {
      /* storage unavailable: keep default */
    }
  }, []);

  const setAdvanced = useCallback((value: boolean) => {
    setState(value);
    try {
      window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0');
    } catch {
      /* ignore */
    }
  }, []);

  return <AdvancedModeContext.Provider value={{ advanced, setAdvanced }}>{children}</AdvancedModeContext.Provider>;
}

export function useAdvancedMode() {
  return useContext(AdvancedModeContext);
}

/** Renders children only in 詳しい表示. */
export function Advanced({ children }: { children: ReactNode }) {
  return useAdvancedMode().advanced ? <>{children}</> : null;
}
