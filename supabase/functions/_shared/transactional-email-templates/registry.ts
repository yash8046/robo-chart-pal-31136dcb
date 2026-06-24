/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'

export interface TemplateEntry {
  component: React.ComponentType<any>
  subject: string | ((data: Record<string, any>) => string)
  to?: string
  displayName?: string
  previewData?: Record<string, any>
}

import { template as sipConfirmation } from './sip-confirmation.tsx'
import { template as sipExecution } from './sip-execution.tsx'
import { template as sipFailure } from './sip-failure.tsx'
import { template as welcome } from './welcome.tsx'
import { template as adminAutoBanAlert } from './admin-auto-ban-alert.tsx'

export const TEMPLATES: Record<string, TemplateEntry> = {
  'sip-confirmation': sipConfirmation,
  'sip-execution': sipExecution,
  'sip-failure': sipFailure,
  'welcome': welcome,
  'admin-auto-ban-alert': adminAutoBanAlert,
}
