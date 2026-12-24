import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const flag = (key: string, name: string) => ({ key, name, description: 'Turns something on.', category: 'ui', enabled: false, value: null, is_kill_switch: false, updated_at: '' });
vi.mock('@/lib/featureFlags', () => ({
  flagStore: { load: async () => {}, get: () => undefined, upsertLocal: () => {} },
  useAllFlags: () => ({ experimental_ui: flag('experimental_ui', 'Experimental UI'), crypto_enabled: flag('crypto_enabled', 'Crypto') }),
}));
vi.mock('@/hooks/useAdminRole', () => ({ useAdminRole: () => ({ has: () => true }) }));

import AdminFlagsPage from '@/pages/admin/AdminFlagsPage';

describe('feature flags page', () => {
  it('says which flag has no effect and does not let anybody switch it', () => {
    render(<AdminFlagsPage />);
    expect(screen.getByRole('switch', { name: 'Experimental UI' })).toBeDisabled();
    expect(screen.getByRole('switch', { name: 'Crypto' })).toBeEnabled();
    expect(screen.getAllByText('Not used')).toHaveLength(1);
    expect(screen.getByText(/switching it has no effect/)).toBeInTheDocument();
  });
});
