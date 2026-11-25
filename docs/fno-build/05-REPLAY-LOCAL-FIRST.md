# 05 — Replay local-first execution (turnkey spec for Lovable)

Make F&O replay run **locally** so buy/sell is instant and the chart never freezes. The server stays
only for: catalog, dataset fetch, and **background** session persistence. This is a surgical refactor
of `src/components/replay/ReplayPanel.tsx` + `supabase/functions/_shared/replay/engine.ts` — **do not
rebuild the engine or add dependencies.** The engine is already pure and client-usable.

**Prereq:** apply the cursor-clamp fix first (PR #6 / `fix/replay-cursor`): `ReplayClock.seek()`
clamps instead of throwing; `ReplayPanel` clamps the cursor on timeline change and stops seeking the
stale clock.

**Why this is safe to do here:** you can run the app and the test suite; verify with the checklist
at the end before merging.

---

## The model
- **Authoritative state lives on the client:** `actions: ReplayAction[]`, `initialCash`, plus
  `cursor/speed/timeframe/contractId`. The ledger is `rebuildReplayLedger(initialCash, actions,
  dataset, cursor)` — already pure, already client-side.
- **Every user action updates local state immediately** (instant). The server is synced in the
  **background** (debounced), never on the critical path.
- The server `checkpoint`/`start` API is unchanged; it's just called in the background.

## Phase 1 — Ledger from local actions
Add state near the other `useState`s:
```ts
const [actions, setActions] = useState<ReplayAction[]>([]);
const [initialCash, setInitialCash] = useState(0);
// Refs so the debounced background sync always reads CURRENT values (no stale closures):
const cursorRef = useRef(0); const speedRef = useRef(1); const tfRef = useRef(60); const contractRef = useRef('');
useEffect(() => { cursorRef.current = cursor; }, [cursor]);
useEffect(() => { speedRef.current = speed; }, [speed]);
useEffect(() => { tfRef.current = timeframe; }, [timeframe]);
useEffect(() => { contractRef.current = contractId; }, [contractId]);
```
Sync local actions/cash whenever the server session changes (load, resume, background reconcile):
```ts
useEffect(() => { if (session) { setActions(session.state.actions ?? []); setInitialCash(Number(session.initial_cash)); } }, [session]);
```
Change the ledger memo to use local state (replaces the `session.state.actions` version):
```ts
const ledger = useMemo(() => session && dataset ? rebuildReplayLedger(initialCash, actions, dataset, cursor) : null, [session, dataset, actions, initialCash, cursor]);
```

## Phase 2 — Background debounced sync (ref-based, non-blocking)
Replace the blocking `checkpoint` for navigation with a background sync that does **not** `pause()`
or set `busy`:
```ts
const pushSync = useCallback(async (order?: ReplayAction) => {
  const current = sessionRef.current; if (!current || !dataset) return;
  try {
    const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities }>({
      action: 'checkpoint', sessionId: current.id, version: current.version,
      cursor: cursorRef.current, speed: speedRef.current, timeframe: tfRef.current,
      contractId: contractRef.current, order,
    });
    setSession(result.session); sessionRef.current = result.session; setCaps(result.capabilities);
  } catch (e) {
    // Local state stays authoritative. Only an ORDER that failed to persist is rolled back.
    if (order) { setActions(a => a.filter(x => x.id !== order.id)); toast.error(e instanceof Error ? e.message : 'Order could not be saved.'); }
  }
}, [dataset]);

const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
const scheduleSync = useCallback(() => {
  if (!sessionRef.current) return;
  if (syncTimer.current) clearTimeout(syncTimer.current);
  syncTimer.current = setTimeout(() => { void pushSync(); }, 700);
}, [pushSync]);
useEffect(() => () => { if (syncTimer.current) clearTimeout(syncTimer.current); }, []);
```
Note `pushSync` reads cursor/speed/timeframe/contract from **refs**, so the debounced call always
sends the latest values — this is the stale-closure fix. Keep the server's version check; on
conflict it just re-syncs on the next change.

## Phase 3 — Local-first handlers (instant)
Rewrite the handlers so the UI updates immediately and the server call is background-only:
```ts
// Navigation — local immediately, persist in background. No pause-and-wait, no busy gating.
const seek = (index: number) => { pause(); setCursor(index); clock.current?.seek(index); scheduleSync(); };
const selectContract = (id: string) => { pause(); setContractId(id); scheduleSync(); };
const setSpeedLocal = (v: number) => { pause(); setSpeed(v); scheduleSync(); };
const setTimeframeLocal = (v: number) => { pause(); setTimeframe(v); scheduleSync(); };

// Play/pause — purely local; persist the cursor when pausing.
const togglePlay = () => {
  if (playing) { pause(); scheduleSync(); return; }
  if (cursor < timeline.length - 1) { clock.current?.seek(cursor); clock.current?.play(speed); setPlaying(true); }
};

// Orders — optimistic: append locally (ledger updates instantly), persist in background, roll back on failure.
const order = async (side: 'buy' | 'sell') => {
  pause();
  if (!(await ensureSession())) return;           // one-time: creates the session + initial cash
  const action: ReplayAction = { id: crypto.randomUUID(), type: 'open', index: cursorRef.current, contractId: contractRef.current, side, lots };
  setActions(a => [...a, action]);                 // instant
  toast.success(`${side === 'buy' ? 'Buy' : 'Sell'} filled · ${lots} lot${lots > 1 ? 's' : ''} ${contract?.symbol ?? ''}`.trim());
  void pushSync(action);                           // background (rolls back + toasts on failure)
};
const exit = (position: ReplayPosition) => {
  const action: ReplayAction = { id: crypto.randomUUID(), type: 'close', index: cursorRef.current, contractId: position.contractId, positionId: position.id };
  setActions(a => [...a, action]);
  void pushSync(action);
};
```
Wire the render call sites to the local setters: the timeframe buttons → `setTimeframeLocal(value)`;
the speed `AppSelect` → `setSpeedLocal(Number(value))`; remove `disabled={busy}` from seek/step/
play/buy/sell (keep `busy` only on the one-time `ensureSession`). Keep `ensureSession` and the
`start`/`resume`/`catalog`/`delete` server calls as they are.

Delete the old blocking `checkpoint` (its persistence role is now `pushSync`).

## Phase 4 — Local session persistence (survive reload without the server)
Persist the local session to the device so a reload restores instantly, before the server responds:
```ts
const storageKey = (uid: string, datasetId: string) => `algoinsight:replay:v1:${uid}:${datasetId}`;
// On meaningful transitions (order, pause, seek-commit) write a compact record:
try { localStorage.setItem(storageKey(user.id, dataset.id), JSON.stringify({ v: 1, actions, cursor, speed, timeframe, contractId, initialCash, sessionId: session?.id })); } catch {}
// On openDay: before the server resume resolves, hydrate from localStorage if present and schema v===1;
// validate cursor against the loaded timeline (clamp), validate actions’ indices <= timeline length.
// If invalid, discard the local record (do NOT wipe other days’ records) and fall back to the server.
```
Guard every read/write in try/catch; a corrupt/old record is discarded, never fatal. Store a schema
`v` for future migration. Do not store credentials.

## Guardrails
- No look-ahead: orders use `cursorRef.current` (the current completed bar); never a future bar.
- Financial math unchanged — the ledger/engine functions are reused as-is.
- Replay must never call any live-trading path.
- The server remains eventually-authoritative via `pushSync`; the version check prevents lost updates.

## Test checklist (run in Lovable before merge)
Unit (vitest): cursor bounds (done in `replayCursor.test.ts`); `rebuildReplayLedger` with
multi-entry/partial-exit; order applied locally equals the server's rebuilt ledger for the same
actions. Mock the network and assert: advancing, buying, selling, and restoring the local session
make **no** `fno-replay` request on the critical path (only the debounced background sync fires,
after a delay).
Manual on Android: place 10 rapid buys → each is instant, chart keeps advancing, no freeze; rapid
seek/scrub → smooth, no per-seek network; reload mid-session → positions/cash restore from local
storage; kill network → trading still works, a toast notes sync is pending.

## Definition of done
Buy/sell and navigation are instant and never freeze the chart; no server request is on the replay
critical path; the ledger/P&L match the server's for the same actions; a session restores locally
after reload; the cursor never goes out of range; existing tests pass.
