import type { ComponentType } from 'react';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface TutorialStepDef {
  id: string;
  /** Which mock screen to render */
  screen: ComponentType<{ highlightId?: string }>;
  /** data-tour-id of the element to highlight inside the screen (omit for full-screen step) */
  highlightId?: string;
  title: string;
  body: string;
  placement?: TooltipPlacement;
  /** label of the “next” button; defaults to Next / Finish */
  nextLabel?: string;
}

export interface TourState {
  open: boolean;
  index: number;
  total: number;
}
