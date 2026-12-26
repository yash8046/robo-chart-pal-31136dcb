import { beforeEach, describe, expect, it } from 'vitest';
import { addRefusal, checkListName, newListRefusal, symbolLimit } from '@/lib/watchlistPolicy';
import { createList, deleteList, FIRST_LIST, openExtraList, openList, openListId, readLists, renameList, setListItems, WATCHLISTS_KEY } from '@/lib/watchlists';
import { stockListSymbols, saveStockInList } from '@/lib/stockWatchlist';

beforeEach(() => localStorage.clear());

describe('watchlist limits', () => {
  it('free and guests hold 5 symbols, paid plans 50', () => {
    expect(['starter', 'starter_plus', 'trader', 'pro'].map(p => symbolLimit(p as never))).toEqual([5, 50, 50, 50]);
    expect(addRefusal('starter', 4, true)).toBeNull();
    expect(addRefusal('starter', 5, true)).toMatchObject({ upgrade: true });
    // A list that was longer before the limit is kept; it only cannot grow.
    expect(addRefusal('starter', 12, true)).toMatchObject({ upgrade: true });
    expect(addRefusal('trader', 5, true)).toBeNull();
    expect(addRefusal('pro', 50, false)).toMatchObject({ upgrade: false });
  });
  it('only Pro and Elite have several lists', () => {
    for (const plan of ['starter', 'starter_plus'] as const) expect(newListRefusal(plan, 1)).toMatchObject({ upgrade: true });
    for (const plan of ['trader', 'pro'] as const) expect(newListRefusal(plan, 1)).toBeNull();
    expect(newListRefusal('pro', 10)).toMatchObject({ upgrade: false });
    // After the plan ends the lists stay, but nothing is added to them.
    expect(addRefusal('starter', 1, false)).toMatchObject({ upgrade: true });
  });
  it('names are trimmed, short and unique', () => {
    expect(checkListName('  My   picks ', [])).toEqual({ name: 'My picks' });
    expect(checkListName('banks', ['Banks'])).toHaveProperty('error');
    expect(checkListName('   ', [])).toHaveProperty('error');
    expect(checkListName('x'.repeat(25), [])).toHaveProperty('error');
  });
});

describe('several watchlists', () => {
  it('a new list opens at once and does not touch the other markets', () => {
    const id = createList('fno', 'Weekly options');
    expect(openListId('fno')).toBe(id);
    expect(openListId('stock')).toBe(FIRST_LIST);
    expect(readLists('stock').lists).toEqual([]);
  });
  it('renames, fills and deletes; deleting the open list goes back to the first', () => {
    const id = createList('crypto', 'Alts');
    setListItems('crypto', id, ['SOLUSDT']);
    renameList('crypto', id, 'Layer 1');
    renameList('crypto', FIRST_LIST, 'Main');
    expect(readLists('crypto')).toEqual({ firstName: 'Main', lists: [{ id, name: 'Layer 1', items: ['SOLUSDT'] }] });
    deleteList('crypto', id);
    expect(openListId('crypto')).toBe(FIRST_LIST);
    expect(openExtraList('crypto')).toBeNull();
  });
  it('survives broken or foreign data on the device', () => {
    localStorage.setItem(WATCHLISTS_KEY, JSON.stringify({ stock: { lists: [null, { id: 'a' }, { id: 'b', name: 'B', items: ['TCS', 4, null] }] } }));
    expect(readLists('stock').lists).toEqual([{ id: 'b', name: 'B', items: ['TCS'] }]);
    openList('stock', 'gone');
    expect(openListId('stock')).toBe(FIRST_LIST);
  });
  it('stocks come from the open list, and an extra list never reaches the account table', async () => {
    const id = createList('stock', 'Banks');
    await saveStockInList('HDFCBANK', true, 0);
    await saveStockInList('SBIN', true, 1);
    expect(await stockListSymbols('user')).toEqual(['HDFCBANK', 'SBIN']);
    await saveStockInList('HDFCBANK', false, 2);
    expect(readLists('stock').lists.find(l => l.id === id)?.items).toEqual(['SBIN']);
  });
});
