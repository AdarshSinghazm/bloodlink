import { useEffect, useRef } from 'react';
import { API, api } from './api.js';

/**
 * Subscribe to a Server-Sent Events stream and call onEvent() on every push.
 * EventSource can't send headers, so we first trade the login token for a
 * 60-second single-purpose ticket and put only that in the URL.
 * Falls back gracefully: the pages also poll, so a dropped stream is not fatal.
 */
export function useStream(path, onEvent) {
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    if (!path) return undefined;
    let es;
    let cancelled = false;
    api('/auth/stream-ticket', { method: 'POST' })
      .then(({ ticket }) => {
        if (cancelled) return;
        es = new EventSource(`${API}/api${path}?ticket=${ticket}`);
        const fire = () => handler.current();
        es.addEventListener('update', fire);
        es.addEventListener('alert', fire);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      es?.close();
    };
  }, [path]);
}
