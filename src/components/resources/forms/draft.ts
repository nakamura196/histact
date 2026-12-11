'use client';

/**
 * Unsaved form input kept across 「サインインし直す」 (the GakuNin RDM sign-in leaves
 * the page). Any ReloginPrompt fires BEFORE_RELOGIN_EVENT; an open form saves what
 * was entered to sessionStorage (this tab only) and puts it back when the page
 * opens again after sign-in.
 */
import { useEffect, useRef } from 'react';

export const BEFORE_RELOGIN_EVENT = 'histact:before-relogin';

const PREFIX = 'histact:draft:';
/** A draft older than this is dropped (a later visit should not resurrect old input). */
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

let leavingForSignIn = false;

/** True once the page is being left for sign-in: "leave this page?" warnings stay quiet. */
export const isLeavingForSignIn = () => leavingForSignIn;

/** Tell forms to keep their input, then let the page go. Called by ReloginPrompt. */
export function prepareForRelogin() {
  window.dispatchEvent(new Event(BEFORE_RELOGIN_EVENT));
  leavingForSignIn = true;
}

export function saveDraft(key: string, data: unknown) {
  try {
    sessionStorage.setItem(PREFIX + key, JSON.stringify({ at: Date.now(), data }));
  } catch {
    // storage unavailable (private mode, quota): the input cannot be kept
  }
}

/** Read and remove the draft for `key`. */
export function takeDraft<T>(key: string): T | null {
  try {
    const raw = sessionStorage.getItem(PREFIX + key);
    if (!raw) return null;
    sessionStorage.removeItem(PREFIX + key);
    const parsed = JSON.parse(raw) as { at: number; data: T };
    return Date.now() - parsed.at < MAX_AGE_MS ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Save `get()` under `key` when the user signs in again from this page (only while `enabled`). */
export function useDraftOnRelogin(key: string, enabled: boolean, get: () => unknown) {
  const latest = useRef(get);
  useEffect(() => {
    latest.current = get;
  });
  useEffect(() => {
    if (!enabled) return;
    const onRelogin = () => saveDraft(key, latest.current());
    window.addEventListener(BEFORE_RELOGIN_EVENT, onRelogin);
    return () => window.removeEventListener(BEFORE_RELOGIN_EVENT, onRelogin);
  }, [key, enabled]);
}
