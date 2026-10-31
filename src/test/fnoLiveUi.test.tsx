import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
import LiveFnoQuotes from '@/components/replay/LiveFnoQuotes';
afterEach(() => { cleanup(); vi.resetAllMocks(); });
describe('F&O frontend data states', () => {
  it('keeps a pending fetch in loading state without quote rows', () => {
    invoke.mockReturnValue(new Promise(() => {})); render(<LiveFnoQuotes kind="options" />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading'); expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
  it('shows unavailable data without fabricated contract prices', async () => {
    invoke.mockImplementation(async (_name, { body }) => ({ data: body.operation === 'underlyings' ? { instruments: [] } : { status: 'unavailable', message: 'Source not configured', retryAfterSeconds: 300 }, error: null }));
    render(<LiveFnoQuotes kind="options" />); await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Source not configured'));
    expect(screen.queryByRole('table')).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Refresh contract quotes' })).toBeDisabled();
  });
  it('reports API failure distinctly from unavailable provider status', async () => {
    invoke.mockResolvedValue({ error: new Error('failed'), data: null }); render(<LiveFnoQuotes kind="futures" />);
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Contract data unavailable.'));
  });
});
