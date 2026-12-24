export function calculateSMA(data: { close: number }[], period: number) {
  const result: { time: string; value: number }[] = [];
  for (let i = period - 1; i < data.length; i++) {
    const sum = data.slice(i - period + 1, i + 1).reduce((a, b) => a + b.close, 0);
    result.push({ time: (data[i] as any).time, value: +(sum / period).toFixed(2) });
  }
  return result;
}

