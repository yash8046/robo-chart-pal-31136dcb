import { useCallback, useEffect, useRef, useState } from 'react';
import { adminRpc, errorMessage } from '@/lib/adminRequests';

/** Result of an admin database function. Loads again when `args` change and ignores answers that arrive late. */
export function useAdminList<T>(name: string, args: Record<string, unknown> = {}) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);
  const key = JSON.stringify(args);
  const load = useCallback(async () => {
    const request = ++latest.current;
    setLoading(true);
    try {
      const result = await adminRpc<T>(name, JSON.parse(key));
      if (request !== latest.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (request !== latest.current) return;
      setError(errorMessage(e));
    }
    setLoading(false);
  }, [name, key]);
  useEffect(() => { void load(); }, [load]);
  return { data, loading, error, load };
}
