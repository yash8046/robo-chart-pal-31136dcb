import { useState, useRef, useEffect, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  MousePointer, Minus, GripVertical, TrendingUp, Activity, Square, Pencil, Zap, Trash2,
  BarChart3, ChevronDown, ChevronRight, Circle, Triangle, Type, ArrowUp, ArrowDown,
  Ruler, Target, Lock, Unlock, Eye, EyeOff, Undo2, Redo2, Magnet, Flag, MessageSquare,
  MoveHorizontal, MoveVertical, ArrowRight, Hash, Columns, Waves, PenTool, Highlighter,
  Eraser, Tag, Crosshair, CornerRightDown, Spline, RotateCcw, StickyNote, Compass,
  ScatterChart, Shield, MapPin, Slash, ChevronsUp, Pin, Info, type LucideIcon
} from 'lucide-react';

export type DrawingMode =
  | 'none'
  // Lines
  | 'hline' | 'vline' | 'trendline' | 'ray' | 'extended_line' | 'arrow_line'
  | 'cross_line' | 'h_ray' | 'info_line'
  | 'v_ray' | 'h_segment' | 'trend_angle' | 'arrow_marker_standalone'
  // Channels
  | 'parallel_channel' | 'disjoint_channel' | 'pitchfork'
  | 'regression_channel' | 'flat_channel' | 'schiff_pitchfork' | 'inside_pitchfork'
  // Fibonacci
  | 'fib_retracement' | 'fib_extension' | 'fib_fan' | 'fib_arc' | 'fib_time_zones' | 'fib_channel'
  | 'fib_trend_based' | 'fib_speed_resistance' | 'fib_spiral' | 'fib_wedge'
  // Shapes
  | 'rectangle' | 'circle' | 'ellipse' | 'triangle' | 'polyline' | 'arc'
  | 'rotated_rectangle' | 'bezier_curve' | 'path_tool'
  // Draw
  | 'pen' | 'brush' | 'highlighter' | 'laser' | 'eraser'
  // Annotations
  | 'text' | 'callout' | 'arrow_marker_up' | 'arrow_marker_down' | 'flag' | 'price_label'
  | 'anchored_text' | 'note_box'
  // Measure
  | 'price_range' | 'date_range' | 'long_position' | 'short_position'
  | 'bars_pattern' | 'risk_reward'
  // Gann
  | 'gann_fan' | 'gann_box' | 'gann_square'
  // Harmonic (XABCD polylines with pattern label)
  | 'harm_gartley' | 'harm_bat' | 'harm_alt_bat' | 'harm_butterfly' | 'harm_crab' | 'harm_deep_crab'
  | 'harm_shark' | 'harm_cypher' | 'harm_abcd' | 'harm_3drives' | 'harm_anti_bat'
  // Elliott Wave (multi-point polylines with wave labels)
  | 'ell_impulse' | 'ell_corrective' | 'ell_triangle' | 'ell_double' | 'ell_triple' | 'ell_diagonal'
  // SMC / Market Structure
  | 'smc_ob_bull' | 'smc_ob_bear' | 'smc_fvg' | 'smc_liquidity' | 'smc_breaker' | 'smc_mitigation'
  | 'smc_bos' | 'smc_choch' | 'smc_eqh_eql'
  // Forecast
  | 'forecast_range'
  ;

// Each new tool delegates to a base interaction mode.
// Drawings store .type as the SPECIFIC mode (e.g. 'harm_bat'); the renderer
// reads BASE_MODE[type] to pick which geometry primitive to draw.
export const BASE_MODE: Partial<Record<DrawingMode, DrawingMode>> = {
  harm_gartley: 'polyline', harm_bat: 'polyline', harm_alt_bat: 'polyline',
  harm_butterfly: 'polyline', harm_crab: 'polyline', harm_deep_crab: 'polyline',
  harm_shark: 'polyline', harm_cypher: 'polyline', harm_abcd: 'polyline',
  harm_3drives: 'polyline', harm_anti_bat: 'polyline',
  ell_impulse: 'polyline', ell_corrective: 'polyline', ell_triangle: 'polyline',
  ell_double: 'polyline', ell_triple: 'polyline', ell_diagonal: 'polyline',
  smc_ob_bull: 'rectangle', smc_ob_bear: 'rectangle', smc_fvg: 'rectangle',
  smc_liquidity: 'rectangle', smc_breaker: 'rectangle', smc_mitigation: 'rectangle',
  smc_bos: 'trendline', smc_choch: 'trendline', smc_eqh_eql: 'hline',
  forecast_range: 'price_range',
};

// Short label drawn ON the shape so the user sees which pattern they placed.
export const PATTERN_LABEL: Partial<Record<DrawingMode, string>> = {
  harm_gartley: 'Gartley', harm_bat: 'Bat', harm_alt_bat: 'Alt Bat',
  harm_butterfly: 'Butterfly', harm_crab: 'Crab', harm_deep_crab: 'Deep Crab',
  harm_shark: 'Shark', harm_cypher: 'Cypher', harm_abcd: 'ABCD',
  harm_3drives: '3 Drives', harm_anti_bat: 'Anti-Bat',
  ell_impulse: 'Elliott 1-2-3-4-5', ell_corrective: 'Elliott A-B-C',
  ell_triangle: 'Elliott Triangle', ell_double: 'Double Combo',
  ell_triple: 'Triple Combo', ell_diagonal: 'Diagonal',
  smc_ob_bull: 'Bull OB', smc_ob_bear: 'Bear OB', smc_fvg: 'FVG',
  smc_liquidity: 'Liquidity', smc_breaker: 'Breaker', smc_mitigation: 'Mitigation',
  smc_bos: 'BOS', smc_choch: 'CHoCH', smc_eqh_eql: 'EQH/EQL',
  forecast_range: 'Forecast',
};

// Each pattern carries a tint so they're visually distinct.
export const PATTERN_COLOR: Partial<Record<DrawingMode, string>> = {
  harm_gartley: '#22d3ee', harm_bat: '#a78bfa', harm_alt_bat: '#c084fc',
  harm_butterfly: '#f472b6', harm_crab: '#fb7185', harm_deep_crab: '#ef4444',
  harm_shark: '#fb923c', harm_cypher: '#facc15', harm_abcd: '#84cc16',
  harm_3drives: '#34d399', harm_anti_bat: '#60a5fa',
  ell_impulse: '#22c55e', ell_corrective: '#ef4444', ell_triangle: '#eab308',
  ell_double: '#a855f7', ell_triple: '#ec4899', ell_diagonal: '#06b6d4',
  smc_ob_bull: '#22c55e', smc_ob_bear: '#ef4444', smc_fvg: '#a855f7',
  smc_liquidity: '#facc15', smc_breaker: '#fb923c', smc_mitigation: '#60a5fa',
  smc_bos: '#22c55e', smc_choch: '#ef4444', smc_eqh_eql: '#94a3b8',
  forecast_range: '#fb7185',
};

export interface DrawingLine {
  id: string;
  type: DrawingMode;
  price?: number;
  points?: { time: number; price: number }[];
  color: string;
  lineWidth?: number;
  opacity?: number;
  text?: string;
  locked?: boolean;
  visible?: boolean;
}

interface ToolDef {
  mode: DrawingMode;
  icon: LucideIcon;
  label: string;
}

interface ToolCategory {
  name: string;
  icon: LucideIcon;
  tools: ToolDef[];
}

export const categories: ToolCategory[] = [
  {
    name: 'Lines',
    icon: TrendingUp,
    tools: [
      { mode: 'trendline', icon: TrendingUp, label: 'Trend Line' },
      { mode: 'ray', icon: ArrowRight, label: 'Ray' },
      { mode: 'extended_line', icon: MoveHorizontal, label: 'Extended Line' },
      { mode: 'info_line', icon: Ruler, label: 'Info Line' },
      { mode: 'trend_angle', icon: Compass, label: 'Trend Angle' },
      { mode: 'hline', icon: Minus, label: 'Horizontal Line' },
      { mode: 'vline', icon: GripVertical, label: 'Vertical Line' },
      { mode: 'cross_line', icon: Crosshair, label: 'Cross Line' },
      { mode: 'arrow_line', icon: CornerRightDown, label: 'Arrow Line' },
      { mode: 'h_ray', icon: MoveHorizontal, label: 'Horizontal Ray' },
      { mode: 'v_ray', icon: MoveVertical, label: 'Vertical Ray' },
      { mode: 'h_segment', icon: Minus, label: 'H-Segment' },
      { mode: 'arrow_marker_standalone', icon: MapPin, label: 'Arrow Marker' },
    ],
  },
  {
    name: 'Channels',
    icon: Columns,
    tools: [
      { mode: 'parallel_channel', icon: Columns, label: 'Parallel Channel' },
      { mode: 'disjoint_channel', icon: Columns, label: 'Disjoint Channel' },
      { mode: 'regression_channel', icon: ScatterChart, label: 'Regression Channel' },
      { mode: 'flat_channel', icon: Columns, label: 'Flat Top/Bottom' },
      { mode: 'pitchfork', icon: Waves, label: 'Pitchfork' },
      { mode: 'schiff_pitchfork', icon: Waves, label: 'Schiff Pitchfork' },
      { mode: 'inside_pitchfork', icon: Waves, label: 'Inside Pitchfork' },
    ],
  },
  {
    name: 'Gann',
    icon: Compass,
    tools: [
      { mode: 'gann_fan', icon: Compass, label: 'Gann Fan' },
      { mode: 'gann_box', icon: Square, label: 'Gann Box' },
      { mode: 'gann_square', icon: Square, label: 'Gann Square' },
    ],
  },
  {
    name: 'Fibonacci',
    icon: Activity,
    tools: [
      { mode: 'fib_retracement', icon: Activity, label: 'Fib Retracement' },
      { mode: 'fib_extension', icon: Activity, label: 'Fib Extension' },
      { mode: 'fib_trend_based', icon: Activity, label: 'Trend-Based Fib' },
      { mode: 'fib_fan', icon: Activity, label: 'Fib Fan' },
      { mode: 'fib_arc', icon: Activity, label: 'Fib Arc' },
      { mode: 'fib_speed_resistance', icon: Activity, label: 'Speed Resistance' },
      { mode: 'fib_spiral', icon: Activity, label: 'Fib Spiral' },
      { mode: 'fib_time_zones', icon: Activity, label: 'Fib Time Zones' },
      { mode: 'fib_channel', icon: Activity, label: 'Fib Channel' },
      { mode: 'fib_wedge', icon: Activity, label: 'Fib Wedge' },
    ],
  },
  {
    name: 'Shapes',
    icon: Square,
    tools: [
      { mode: 'rectangle', icon: Square, label: 'Rectangle' },
      { mode: 'rotated_rectangle', icon: RotateCcw, label: 'Rotated Rect' },
      { mode: 'circle', icon: Circle, label: 'Circle' },
      { mode: 'ellipse', icon: Circle, label: 'Ellipse' },
      { mode: 'triangle', icon: Triangle, label: 'Triangle' },
      { mode: 'bezier_curve', icon: Spline, label: 'Bezier Curve' },
      { mode: 'polyline', icon: PenTool, label: 'Polyline' },
      { mode: 'path_tool', icon: PenTool, label: 'Path Tool' },
      { mode: 'arc', icon: Waves, label: 'Arc' },
    ],
  },
  {
    name: 'Draw',
    icon: Pencil,
    tools: [
      { mode: 'pen', icon: Pencil, label: 'Pen' },
      { mode: 'brush', icon: PenTool, label: 'Brush' },
      { mode: 'highlighter', icon: Highlighter, label: 'Highlighter' },
      { mode: 'eraser', icon: Eraser, label: 'Eraser' },
      { mode: 'laser', icon: Zap, label: 'Laser' },
    ],
  },
  {
    name: 'Annotate',
    icon: Type,
    tools: [
      { mode: 'text', icon: Type, label: 'Text' },
      { mode: 'anchored_text', icon: Type, label: 'Anchored Text' },
      { mode: 'note_box', icon: StickyNote, label: 'Note Box' },
      { mode: 'callout', icon: MessageSquare, label: 'Callout' },
      { mode: 'arrow_marker_up', icon: ArrowUp, label: 'Arrow Up' },
      { mode: 'arrow_marker_down', icon: ArrowDown, label: 'Arrow Down' },
      { mode: 'flag', icon: Flag, label: 'Flag' },
      { mode: 'price_label', icon: Tag, label: 'Price Label' },
    ],
  },
  {
    name: 'Measure',
    icon: Ruler,
    tools: [
      { mode: 'price_range', icon: MoveVertical, label: 'Price Range' },
      { mode: 'date_range', icon: MoveHorizontal, label: 'Date Range' },
      { mode: 'bars_pattern', icon: BarChart3, label: 'Bars Pattern' },
      { mode: 'risk_reward', icon: Shield, label: 'Risk/Reward' },
      { mode: 'long_position', icon: ArrowUp, label: 'Long Position' },
      { mode: 'short_position', icon: ArrowDown, label: 'Short Position' },
      { mode: 'info_line', icon: Ruler, label: 'Ruler' },
      { mode: 'forecast_range', icon: Target, label: 'Forecast Range' },
    ],
  },
  {
    name: 'Harmonic',
    icon: Activity,
    tools: [
      { mode: 'harm_gartley', icon: Activity, label: 'Gartley (XABCD)' },
      { mode: 'harm_bat', icon: Activity, label: 'Bat Pattern' },
      { mode: 'harm_alt_bat', icon: Activity, label: 'Alternate Bat' },
      { mode: 'harm_butterfly', icon: Activity, label: 'Butterfly' },
      { mode: 'harm_crab', icon: Activity, label: 'Crab Pattern' },
      { mode: 'harm_deep_crab', icon: Activity, label: 'Deep Crab' },
      { mode: 'harm_shark', icon: Activity, label: 'Shark Pattern' },
      { mode: 'harm_cypher', icon: Activity, label: 'Cypher Pattern' },
      { mode: 'harm_abcd', icon: Activity, label: 'ABCD Pattern' },
      { mode: 'harm_3drives', icon: Activity, label: '3-Drives Pattern' },
      { mode: 'harm_anti_bat', icon: Activity, label: 'Anti-Bat' },
    ],
  },
  {
    name: 'Elliott',
    icon: Waves,
    tools: [
      { mode: 'ell_impulse', icon: Waves, label: 'Elliott Impulse (1-5)' },
      { mode: 'ell_corrective', icon: Waves, label: 'Elliott Corrective (A-B-C)' },
      { mode: 'ell_triangle', icon: Waves, label: 'Elliott Triangle' },
      { mode: 'ell_double', icon: Waves, label: 'Elliott Double Combo' },
      { mode: 'ell_triple', icon: Waves, label: 'Elliott Triple Combo' },
      { mode: 'ell_diagonal', icon: Waves, label: 'Elliott Diagonal' },
    ],
  },
  {
    name: 'Structure',
    icon: BarChart3,
    tools: [
      { mode: 'smc_ob_bull', icon: Square, label: 'Order Block (Bull)' },
      { mode: 'smc_ob_bear', icon: Square, label: 'Order Block (Bear)' },
      { mode: 'smc_fvg', icon: Square, label: 'Fair Value Gap' },
      { mode: 'smc_liquidity', icon: Square, label: 'Liquidity Zone' },
      { mode: 'smc_breaker', icon: Square, label: 'Breaker Block' },
      { mode: 'smc_mitigation', icon: Square, label: 'Mitigation Block' },
      { mode: 'smc_bos', icon: TrendingUp, label: 'BOS (Break of Structure)' },
      { mode: 'smc_choch', icon: TrendingUp, label: 'CHoCH (Change of Character)' },
      { mode: 'smc_eqh_eql', icon: Minus, label: 'Equal Highs / Lows' },
    ],
  },
];

const TOOL_EDUCATION: Partial<Record<DrawingMode, { what: string; how: string }>> = {
  trendline: { what: 'Marks the direction of a move by connecting swing highs or lows.', how: 'Tap two important candles to draw the line, then watch how price reacts near it.' },
  hline: { what: 'Shows one fixed price level for support, resistance, entry, or stop.', how: 'Tap the exact price zone you want to track across the chart.' },
  vline: { what: 'Marks a specific time or candle on the chart.', how: 'Tap the candle/date you want to remember for earnings, news, or breakout timing.' },
  fib_retracement: { what: 'Highlights possible pullback zones after a strong move.', how: 'Drag from swing low to high in an up move, or high to low in a down move.' },
  rectangle: { what: 'Highlights a price zone such as demand, supply, or consolidation.', how: 'Drag around the candles or price area you want to monitor.' },
  text: { what: 'Adds a quick written note on the chart.', how: 'Tap where the note should sit and type your observation.' },
  price_range: { what: 'Measures price movement and percentage change.', how: 'Drag from the start price to the end price to measure the move.' },
  date_range: { what: 'Measures how much time passed between two candles.', how: 'Drag from the first candle to the last candle in the period.' },
  long_position: { what: 'Plans a LONG setup with entry, target, and risk zones.', how: 'Place it at your planned entry, then adjust target and stop levels.' },
  short_position: { what: 'Plans a SHORT setup with entry, target, and risk zones.', how: 'Place it at your planned entry, then adjust target and stop levels.' },
  risk_reward: { what: 'Compares potential reward versus risk before a trade.', how: 'Place entry first, then align the target and stop with your plan.' },
};

export function getDrawingToolEducation(mode: DrawingMode, label: string) {
  if (TOOL_EDUCATION[mode]) return TOOL_EDUCATION[mode]!;
  const category = categories.find(cat => cat.tools.some(tool => tool.mode === mode))?.name;
  const defaults: Record<string, { what: string; how: string }> = {
    Lines: { what: `${label} helps mark direction, levels, or timing directly on the chart.`, how: 'Select it, tap the first anchor point, then tap or drag to the next important price/time point.' },
    Channels: { what: `${label} frames price movement inside a trend channel.`, how: 'Anchor it on the trend structure, then use the channel edges as possible support or resistance zones.' },
    Gann: { what: `${label} projects geometric time and price levels from a key pivot.`, how: 'Start from an important high or low, then use the projected lines as reference zones.' },
    Fibonacci: { what: `${label} projects possible reaction levels from a prior price swing.`, how: 'Choose the major swing points and read the generated levels as planning zones, not guarantees.' },
    Shapes: { what: `${label} visually marks a pattern, range, or area of interest.`, how: 'Drag over the chart area you want to highlight, then adjust the anchors if needed.' },
    Draw: { what: `${label} is a freehand marking tool for quick visual notes.`, how: 'Drag on the chart to sketch, highlight, erase, or point out the area you are studying.' },
    Annotate: { what: `${label} adds context to a candle, level, or trading idea.`, how: 'Tap the chart where the note or marker should appear, then use it to label your observation.' },
    Measure: { what: `${label} measures price, time, bars, or trade planning zones.`, how: 'Drag between the two points you want to compare and review the displayed values.' },
    Harmonic: { what: `${label} maps a harmonic XABCD price structure for potential reversal zones.`, how: 'Tap the X, A, B, C, then D pivots in order; the connected legs project the pattern shape.' },
    Elliott: { what: `${label} sketches an Elliott Wave count from your chosen pivots.`, how: 'Tap each wave pivot in order (e.g. 1-2-3-4-5 or A-B-C); the polyline shows the wave structure.' },
    Structure: { what: `${label} marks an SMC/ICT zone or structural break for context.`, how: 'Drag a rectangle around the order block / FVG / liquidity zone, or anchor a structural break line between two pivots.' },
  };
  return defaults[category || ''] || { what: `${label} helps mark chart observations.`, how: 'Select the tool, place it on the chart, then adjust anchors around the area you want to study.' };
}

interface ChartDrawingToolsProps {
  activeMode: DrawingMode;
  onModeChange: (mode: DrawingMode) => void;
  drawings: DrawingLine[];
  onClearAll: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  showPatterns?: boolean;
  onTogglePatterns?: () => void;
  onPinTool?: (mode: DrawingMode) => void;
  isPinned?: (mode: DrawingMode) => boolean;
}

export default function ChartDrawingTools({
  activeMode,
  onModeChange,
  drawings,
  onClearAll,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  showPatterns,
  onTogglePatterns,
  onPinTool,
  isPinned,
}: ChartDrawingToolsProps) {
  const [expanded, setExpanded] = useState(false);
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number; maxH: number; width: number } | null>(null);

  useEffect(() => {
    if (!expanded || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const padding = 8;
    const PANEL_W = 240;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const width = Math.min(PANEL_W, viewportW - padding * 2);

    // Edge-aware HORIZONTAL placement:
    // Button on right edge → open panel to the LEFT (so it stays inside viewport).
    // Button on left edge → open to the RIGHT.
    const spaceRight = viewportW - rect.right - padding;
    const spaceLeft = rect.left - padding;
    let left: number;
    if (spaceLeft >= width + 4) {
      left = rect.left - width - 4;          // open left
    } else if (spaceRight >= width + 4) {
      left = rect.right + 4;                  // open right
    } else {
      left = Math.max(padding, viewportW - width - padding); // clamp inside
    }

    // VERTICAL placement
    const spaceBelow = viewportH - rect.bottom - padding;
    const spaceAbove = rect.top - padding;
    let top: number;
    let maxH: number;
    if (spaceBelow >= 200) {
      top = rect.bottom + 4;
      maxH = spaceBelow;
    } else if (spaceAbove >= 200) {
      maxH = spaceAbove;
      top = Math.max(padding, rect.top - Math.min(maxH, 500) - 4);
    } else {
      top = padding;
      maxH = viewportH - padding * 2;
    }

    setPosition({ top, left, maxH, width });
  }, [expanded]);

  useEffect(() => {
    if (!expanded) return;
    const handler = (e: Event) => {
      const target = e.target as Node;
      if (
        dropdownRef.current && !dropdownRef.current.contains(target) &&
        buttonRef.current && !buttonRef.current.contains(target)
      ) {
        setExpanded(false);
        setOpenCategory(null);
      }
    };
    document.addEventListener('mousedown', handler);
    document.addEventListener('touchstart', handler, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handler);
      document.removeEventListener('touchstart', handler);
    };
  }, [expanded]);

  // Find active tool label
  const activeLabel = (() => {
    if (activeMode === 'none') return 'Draw';
    for (const cat of categories) {
      const t = cat.tools.find(t => t.mode === activeMode);
      if (t) return t.label;
    }
    return 'Draw';
  })();

  const activeIcon = (() => {
    if (activeMode === 'none') return MousePointer;
    for (const cat of categories) {
      const t = cat.tools.find(t => t.mode === activeMode);
      if (t) return t.icon;
    }
    return MousePointer;
  })();
  const ActiveIcon = activeIcon;

  const dropdown = expanded && position ? createPortal(
    <div
      ref={dropdownRef}
      className="fixed z-[9999] bg-card border border-border rounded-lg shadow-xl overflow-y-auto overscroll-contain scrollbar-thin touch-pan-y animate-fade-in"
      style={{
        top: position.top,
        left: position.left,
        maxHeight: Math.min(position.maxH, 500),
        width: position.width,
        WebkitOverflowScrolling: 'touch',
      } as CSSProperties}
      onTouchMove={(e) => e.stopPropagation()}
    >
      <div className="flex flex-col p-1">
        {/* Select / None */}
        <button
          onClick={() => { onModeChange('none'); setExpanded(false); setOpenCategory(null); }}
          className={`flex items-center gap-2.5 px-3 py-2 rounded text-xs font-mono transition-colors w-full text-left active:scale-[0.98] ${
            activeMode === 'none' ? 'bg-primary/20 text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-accent'
          }`}
        >
          <MousePointer className="w-4 h-4 flex-shrink-0" />
          <span>Select</span>
        </button>

        <div className="h-px bg-border my-1" />

        {/* Categories */}
        {categories.map((cat) => {
          const isOpen = openCategory === cat.name;
          const hasTool = cat.tools.some(t => t.mode === activeMode);
          const CatIcon = cat.icon;

          return (
            <div key={cat.name}>
              <button
                onClick={() => setOpenCategory(isOpen ? null : cat.name)}
                className={`flex items-center justify-between w-full px-3 py-2 rounded text-xs font-mono transition-colors active:scale-[0.98] ${
                  hasTool ? 'text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <CatIcon className="w-4 h-4 flex-shrink-0" />
                  {cat.name}
                </span>
                <ChevronRight className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
              </button>

              {isOpen && (
                <div className="ml-3 border-l border-border/50 pl-1">
                  {cat.tools.map((tool) => (
                    <div key={tool.mode} className="flex items-center">
                      <button
                        onClick={() => {
                          onModeChange(tool.mode);
                          setExpanded(false);
                          setOpenCategory(null);
                        }}
                        className={`flex-1 flex items-center gap-2.5 px-3 py-1.5 rounded text-[11px] font-mono transition-colors text-left active:scale-[0.98] ${
                          activeMode === tool.mode
                            ? 'bg-primary/20 text-primary font-semibold'
                            : 'text-muted-foreground hover:text-foreground hover:bg-accent'
                        }`}
                      >
                        <tool.icon className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>{tool.label}</span>
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          const education = getDrawingToolEducation(tool.mode, tool.label);
                          window.alert(`${tool.label}\n\nWhat it does:\n${education.what}\n\nHow to use:\n${education.how}`);
                        }}
                        className="p-1.5 rounded transition-colors flex-shrink-0 text-muted-foreground/50 hover:text-primary"
                        title={`Info about ${tool.label}`}
                        aria-label={`Info about ${tool.label}`}
                      >
                        <Info className="w-3.5 h-3.5" />
                      </button>
                      {onPinTool && (
                        <button
                          onClick={(e) => { e.stopPropagation(); onPinTool(tool.mode); }}
                          className={`p-1.5 rounded transition-colors flex-shrink-0 ${
                            isPinned?.(tool.mode) ? 'text-primary' : 'text-muted-foreground/30 hover:text-muted-foreground'
                          }`}
                          title={isPinned?.(tool.mode) ? 'Unpin from toolbar' : 'Pin to toolbar'}
                          aria-label={isPinned?.(tool.mode) ? `Unpin ${tool.label}` : `Pin ${tool.label}`}
                        >
                          <Pin className="w-3.5 h-3.5" fill={isPinned?.(tool.mode) ? 'currentColor' : 'none'} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}

        <div className="h-px bg-border my-1" />

        {/* Undo / Redo */}
        <div className="flex items-center gap-1 px-2 py-1">
          <button
            onClick={() => { onUndo?.(); }}
            disabled={!canUndo}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded text-[11px] font-mono transition-colors active:scale-[0.98] disabled:opacity-30 text-muted-foreground hover:text-foreground hover:bg-accent"
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
          <button
            onClick={() => { onRedo?.(); }}
            disabled={!canRedo}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded text-[11px] font-mono transition-colors active:scale-[0.98] disabled:opacity-30 text-muted-foreground hover:text-foreground hover:bg-accent"
          >
            <Redo2 className="w-3.5 h-3.5" /> Redo
          </button>
        </div>

        <div className="h-px bg-border my-1" />

        {onTogglePatterns && (
          <button
            onClick={() => { onTogglePatterns(); setExpanded(false); }}
            className={`flex items-center gap-2.5 px-3 py-2 rounded text-xs font-mono transition-colors w-full text-left active:scale-[0.98] ${
              showPatterns ? 'bg-primary/20 text-primary font-semibold' : 'text-muted-foreground hover:text-foreground hover:bg-accent'
            }`}
          >
            <BarChart3 className="w-4 h-4 flex-shrink-0" />
            <span>Patterns</span>
          </button>
        )}

        {drawings.length > 0 && (
          <button
            onClick={() => { onClearAll(); setExpanded(false); }}
            className="flex items-center gap-2.5 px-3 py-2 rounded text-xs font-mono text-loss hover:bg-loss/10 transition-colors w-full text-left active:scale-[0.98]"
          >
            <Trash2 className="w-4 h-4 flex-shrink-0" />
            <span>Clear All ({drawings.length})</span>
          </button>
        )}
      </div>
    </div>,
    document.body
  ) : null;

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        onClick={() => setExpanded(prev => !prev)}
        className={`flex items-center gap-1 px-2 py-1.5 rounded text-[10px] sm:text-xs font-mono transition-colors min-h-[32px] active:scale-95 ${
          activeMode !== 'none'
            ? 'bg-primary/20 text-primary font-semibold'
            : 'text-muted-foreground hover:text-foreground hover:bg-accent'
        }`}
        title="Drawing tools"
      >
        <ActiveIcon className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{activeMode === 'none' ? 'Draw' : activeLabel}</span>
        <ChevronDown className={`w-3 h-3 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>
      {dropdown}
    </div>
  );
}
