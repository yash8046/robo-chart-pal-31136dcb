import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/contexts/GamificationContext', () => ({ useGamificationContext: () => ({ trackFeatureUse: async () => {}, awardXP: async () => {} }) }));

import ChartOverlay from '@/components/ChartOverlay';
import type { DrawingMode } from '@/components/ChartDrawingTools';
import DrawingToolsSheet from '@/components/DrawingToolsSheet';
import { useChartDrawings } from '@/hooks/useChartDrawings';

/** A chart of 100 candles, 5 pixels each, one unit of price per pixel. */
const T0 = 1_800_000_000, STEP = 300, N = 100;
function fakeChart() {
  const element = document.createElement('div');
  document.body.append(element);
  element.getBoundingClientRect = () => ({ left: 0, top: 0, right: 560, bottom: 430, width: 560, height: 430 }) as DOMRect;
  const times = Array.from({ length: N }, (_, i) => T0 + i * STEP);
  let primitive: { paneViews: () => { renderer: () => { draw: (t: unknown) => void } }[] } | null = null;
  const chart = {
    chartElement: () => element, paneSize: () => ({ width: 500, height: 400 }), options: () => ({ timeScale: { barSpacing: 5 } }), priceScale: () => ({ width: () => 0 }),
    timeScale: () => ({ timeToCoordinate: (t: number) => { const i = times.indexOf(t); return i < 0 ? null : i * 5; }, getVisibleLogicalRange: () => null }),
  };
  /** Colours of the lines in the last picture. */
  const lines: string[] = [];
  let color = '';
  const context = new Proxy({}, {
    get: (_, k) => (k === 'measureText' ? () => ({ width: 20 }) : k === 'stroke' ? () => { lines.push(color); } : () => {}),
    set: (_, k, value) => { if (k === 'strokeStyle') color = String(value); return true; },
  });
  const paint = () => (lines.length = 0, primitive)?.paneViews()[0].renderer().draw({ useMediaCoordinateSpace: (f: (s: unknown) => void) => f({ context, mediaSize: { width: 500, height: 400 } }) });
  const series = {
    data: () => times.map(time => ({ time })), priceToCoordinate: (p: number) => 1000 - p, coordinateToPrice: (y: number) => 1000 - y,
    priceFormatter: () => ({ format: (p: number) => p.toFixed(2) }), subscribeDataChanged: () => {}, unsubscribeDataChanged: () => {},
    attachPrimitive: (p: never) => { primitive = p; (p as { attached: (a: unknown) => void }).attached({ requestUpdate: paint }); }, detachPrimitive: () => { primitive = null; },
  };
  return { chart: chart as never, series: series as never, element, lines };
}

let api: ReturnType<typeof useChartDrawings>;
function Chart({ fake, symbol = 'TCS' }: { fake: ReturnType<typeof fakeChart>; symbol?: string }) {
  api = useChartDrawings(symbol);
  return <ChartOverlay chart={fake.chart} series={fake.series} drawingMode={api.drawingMode} drawingModeRef={api.drawingModeRef} drawings={api.drawings} onAddDrawing={api.addDrawing} onFinishDrawing={api.finishDrawing} onRemoveDrawing={api.removeDrawing} onUpdateDrawing={api.updateDrawing} />;
}
type Spot = [number, number];
/** A finger on the drawing layer while a tool is active, else on the chart. */
const finger = (target: Element, path: Spot[], pointerId = 1) => {
  const at = ([clientX, clientY]: Spot) => ({ clientX, clientY, pointerId, pointerType: 'touch', isPrimary: pointerId === 1, button: 0 });
  act(() => { fireEvent(target, pointer('pointerdown', at(path[0]))); });
  for (const p of path.slice(1)) act(() => { fireEvent(target, pointer('pointermove', at(p))); });
  act(() => { fireEvent(target, pointer('pointerup', at(path[path.length - 1]))); });
};
const pointer = (type: string, init: Record<string, unknown>) => Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: init.clientX as number, clientY: init.clientY as number }), { pointerId: init.pointerId, pointerType: init.pointerType, isPrimary: init.isPrimary });
const layer = () => document.querySelector('[data-drawing-layer]')!;
const pick = (mode: DrawingMode) => act(() => api.setDrawingMode(mode));
const candle = (i: number) => T0 + i * STEP;

let fake: ReturnType<typeof fakeChart>;
beforeEach(() => { localStorage.clear(); document.body.replaceChildren(); fake = fakeChart(); });

describe('drawing with a finger', () => {
  it('places a trend line by dragging, and chooses it so it can be moved', () => {
    render(<Chart fake={fake} />);
    pick('trendline');
    finger(layer(), [[52, 300], [150, 220], [203, 180]]);
    expect(api.drawings).toMatchObject([{ type: 'trendline', points: [{ time: candle(10), price: 700 }, { time: candle(41), price: 820 }] }]);
    expect(api.drawingMode).toBe('none');
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
  });

  it('places the same line with two taps', () => {
    render(<Chart fake={fake} />);
    pick('trendline');
    finger(layer(), [[50, 300]]);
    expect(api.drawings).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toBe('Trend Line. Tap point 2 of 2');
    finger(layer(), [[200, 180]]);
    expect(api.drawings[0].points).toEqual([{ time: candle(10), price: 700 }, { time: candle(40), price: 820 }]);
  });

  it('takes one tap per point of a pattern', () => {
    render(<Chart fake={fake} />);
    pick('harm_bat');
    ([[50, 300], [100, 200], [150, 260], [200, 210], [250, 290]] as Spot[]).forEach((p, i) => { expect(screen.getByRole('status').textContent).toContain(`point ${'XABCD'[i]}`); finger(layer(), [p]); });
    expect(api.drawings[0].points).toHaveLength(5);
  });

  it('ends an open line with Done', () => {
    render(<Chart fake={fake} />);
    pick('polyline');
    for (const p of [[50, 300], [100, 200], [150, 260]] as Spot[]) finger(layer(), [p]);
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(api.drawings[0]).toMatchObject({ type: 'polyline', points: [{}, {}, {}] });
  });

  it('asks for the text in the app and saves nothing after Cancel', async () => {
    render(<Chart fake={fake} />);
    pick('text');
    finger(layer(), [[100, 200]]);
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(api.drawings).toHaveLength(0);
    pick('text');
    finger(layer(), [[100, 200]]);
    fireEvent.change(await screen.findByLabelText('Text on the chart'), { target: { value: 'Support' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.drawings[0]).toMatchObject({ type: 'text', text: 'Support', points: [{ time: candle(20), price: 800 }] });
  });

  it('a second finger does not leave half a line behind', () => {
    render(<Chart fake={fake} />);
    pick('pen');
    act(() => { fireEvent(layer(), pointer('pointerdown', { clientX: 50, clientY: 300, pointerId: 1, pointerType: 'touch', isPrimary: true })); });
    finger(layer(), [[200, 200], [230, 200]], 2);
    act(() => { fireEvent(layer(), pointer('pointerup', { clientX: 90, clientY: 300, pointerId: 1, pointerType: 'touch', isPrimary: true })); });
    expect(api.drawings).toHaveLength(0);
  });
});

describe('the laser pointer', () => {
  it('leaves a red trail that fades, and saves nothing', async () => {
    render(<Chart fake={fake} />);
    pick('laser');
    finger(layer(), [[100, 200], [150, 220], [200, 180]]);
    expect(fake.lines).toContain('#ef4444');
    expect(api.drawings).toEqual([]);
    expect(api.drawingMode).toBe('laser');
    await waitFor(() => expect(fake.lines).not.toContain('#ef4444'), { timeout: 3000 });
  });
});

describe('changing a drawing', () => {
  const withLine = () => {
    render(<Chart fake={fake} />);
    pick('trendline');
    finger(layer(), [[50, 300], [200, 180]]);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  };

  it('a tap on the line chooses it, a tap beside it lets go', () => {
    withLine();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
    finger(fake.element, [[125, 240]]);
    expect(screen.getByRole('button', { name: 'Delete' })).toBeTruthy();
    finger(fake.element, [[400, 60]]);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('scrolling the chart across a line does not move it; dragging the chosen one does, in one undo step', async () => {
    withLine();
    const before = api.drawings[0].points;
    finger(fake.element, [[125, 240], [175, 240]]);
    expect(api.drawings[0].points).toBe(before);
    finger(fake.element, [[125, 240]]);
    finger(fake.element, [[125, 240], [140, 230], [150, 220]]);
    expect(api.drawings[0].points).toEqual([{ time: candle(15), price: 720 }, { time: candle(45), price: 840 }]);
    await waitFor(() => expect(api.canUndo).toBe(true));
    act(() => api.undo());
    expect(api.drawings[0].points).toEqual(before);
  });

  it('an end point moves alone, and a locked drawing not at all', () => {
    withLine();
    finger(fake.element, [[125, 240]]);
    finger(fake.element, [[200, 180], [230, 150], [250, 100]]);
    expect(api.drawings[0].points).toEqual([{ time: candle(10), price: 700 }, { time: candle(50), price: 900 }]);
    fireEvent.click(screen.getByRole('button', { name: 'Lock' }));
    finger(fake.element, [[250, 100], [260, 150], [270, 200]]);
    expect(api.drawings[0].points![1]).toEqual({ time: candle(50), price: 900 });
  });

  it('a hidden drawing can be brought back', () => {
    withLine();
    finger(fake.element, [[125, 240]]);
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(api.drawings[0].visible).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Show the hidden drawing' }));
    expect(api.drawings[0].visible).toBe(true);
  });

  it('the eraser deletes what it wipes over, but nothing that is locked', () => {
    withLine();
    pick('eraser');
    finger(layer(), [[400, 300], [300, 260], [130, 238]]);
    expect(api.drawings).toHaveLength(0);
    act(() => api.undo());
    act(() => api.updateDrawing(api.drawings[0].id, { locked: true }));
    finger(layer(), [[130, 238]]);
    expect(api.drawings).toHaveLength(1);
  });
});

it('keeps the drawings of two symbols apart when the chart switches between them', () => {
  function Switch() { const [symbol, setSymbol] = useState('TCS'); return <><button onClick={() => setSymbol(s => (s === 'TCS' ? 'INFY' : 'TCS'))}>switch</button><Chart fake={fake} symbol={symbol} /></>; }
  const page = render(<Switch />);
  pick('hline');
  finger(layer(), [[100, 200]]);
  expect(api.drawings).toMatchObject([{ price: 800 }]);
  fireEvent.click(screen.getByText('switch'));
  expect(api.drawings).toEqual([]);
  expect(api.canUndo).toBe(false);
  fireEvent.click(screen.getByText('switch'));
  expect(api.drawings).toMatchObject([{ type: 'hline', price: 800 }]);
  page.unmount();
  render(<Chart fake={fake} />); // the app was closed and opened again
  expect(api.drawings).toMatchObject([{ type: 'hline', price: 800 }]);
});

describe('the list of tools', () => {
  it('searches all tools, also while the short list of favourites is open', () => {
    Element.prototype.scrollIntoView = vi.fn(); // jsdom has none
    const pick = vi.fn();
    render(<DrawingToolsSheet drawingMode="none" setDrawingMode={pick} onClose={() => {}} isPinned={() => false} togglePin={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText('Search drawing tools'), { target: { value: 'pitchfork' } });
    expect(screen.queryByText(/No tools match/)).toBeNull();
    expect(screen.getAllByText(/pitchfork/i).length).toBeGreaterThanOrEqual(3);
  });
});
