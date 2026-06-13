import { createContext, useContext, ReactNode } from 'react';
import * as MockData from './mockData';

type Ctx = typeof MockData;

const MockDataContext = createContext<Ctx>(MockData);

/**
 * Provides immutable, fully-static mock data to every tutorial mock screen.
 * No backend calls, no auth, no live state — guarantees the tour works offline.
 */
export function TutorialMockDataProvider({ children }: { children: ReactNode }) {
  return <MockDataContext.Provider value={MockData}>{children}</MockDataContext.Provider>;
}

export const useMockData = () => useContext(MockDataContext);
