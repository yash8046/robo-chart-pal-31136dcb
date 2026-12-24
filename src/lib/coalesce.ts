/**
 * Overlapping calls share work: one run at a time, plus a single follow-up for everyone who asked while it
 * was running. The follow-up starts after they asked, so a reload requested after a trade never answers
 * with data read before it, and an older read can no longer land on top of a newer one.
 * A run stuck on a dead connection stops being waited for after `staleMs`.
 */
export function coalesce(run: () => Promise<void>, staleMs = 10_000): () => Promise<void> {
  let running: Promise<void> | null = null;
  let next: Promise<void> | null = null;
  let startedAt = 0;

  const start = () => {
    startedAt = Date.now();
    const mine: Promise<void> = run().finally(() => { if (running === mine) running = null; });
    running = mine;
    return mine;
  };

  return () => {
    if (!running || Date.now() - startedAt > staleMs) { next = null; return start(); }
    if (!next) {
      const mine: Promise<void> = running.catch(() => {}).then(() => {
        if (next === mine) next = null;
        return running ?? start();
      });
      next = mine;
    }
    return next;
  };
}
