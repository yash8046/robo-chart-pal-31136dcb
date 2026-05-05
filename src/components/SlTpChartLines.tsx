import { useEffect, useRef } from 'react';
import { useTradingStore } from '@/stores/tradingStore';

interface Props {
  series: any; // ISeriesApi from lightweight-charts
  symbol: string;
}

/**
 * Renders horizontal price lines on the chart for active SL/TP bracket orders.
 * SL lines are red, TP lines are green. Entry price shown as a blue dashed line.
 */
export default function SlTpChartLines({ series, symbol }: Props) {
  const limitOrders = useTradingStore((s) => s.limitOrders);
  const linesRef = useRef<any[]>([]);

  useEffect(() => {
    if (!series) return;

    // Clean up old lines
    linesRef.current.forEach((line) => {
      try { series.removePriceLine(line); } catch {}
    });
    linesRef.current = [];

    // Find active bracket orders for this symbol
    const activeBracketOrders = limitOrders.filter(
      (o) => o.symbol === symbol && o.bracketGroupId && (o.status === 'open' || o.status === 'pending')
    );

    // Also find parent bracket entries to show entry line
    const parentOrders = limitOrders.filter(
      (o) => o.symbol === symbol && o.orderCategory === 'bracket' && o.status === 'filled' && o.executedPrice
    );

    // Get unique bracket groups that have active children
    const activeGroups = new Set(activeBracketOrders.map(o => o.bracketGroupId));

    // Draw entry price lines for active bracket groups
    parentOrders.forEach((parent) => {
      if (!parent.bracketGroupId || !activeGroups.has(parent.bracketGroupId)) return;
      if (!parent.executedPrice) return;
      try {
        const line = series.createPriceLine({
          price: parent.executedPrice,
          color: '#3B82F6',
          lineWidth: 1,
          lineStyle: 2, // Dashed
          axisLabelVisible: true,
          title: 'Entry',
        });
        linesRef.current.push(line);
      } catch {}
    });

    // Draw SL and TP lines
    activeBracketOrders.forEach((order) => {
      const isSL = order.orderCategory === 'stop_loss';
      const isTP = order.orderCategory === 'target';
      if (!isSL && !isTP) return;

      try {
        const line = series.createPriceLine({
          price: order.limitPrice,
          color: isSL ? '#EF4444' : '#22C55E',
          lineWidth: 2,
          lineStyle: 0, // Solid
          axisLabelVisible: true,
          title: isSL ? 'SL' : 'TP',
        });
        linesRef.current.push(line);
      } catch {}
    });

    return () => {
      linesRef.current.forEach((line) => {
        try { series.removePriceLine(line); } catch {}
      });
      linesRef.current = [];
    };
  }, [series, symbol, limitOrders]);

  return null;
}
