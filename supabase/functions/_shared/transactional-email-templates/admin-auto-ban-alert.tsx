/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Button, Container, Head, Heading, Html, Preview, Section, Text,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Algo Insight'
const ADMIN_URL = 'https://www.algoinsight.in/admin/users'

interface Props {
  bannedEmail?: string
  bannedName?: string | null
  reason?: string
  source?: string
  signals?: Record<string, unknown>
  expiresAt?: string
}

const SOURCE_LABEL: Record<string, string> = {
  rapid_trades: 'Rapid-fire trading',
  credit_abuse: 'Credit / AI quota abuse',
  rate_limit: 'Repeated rate-limit hits',
  multi_account: 'Multiple accounts on one network',
}

const AutoBanAlertEmail = ({ bannedEmail, bannedName, reason, source, signals, expiresAt }: Props) => {
  const label = SOURCE_LABEL[source ?? ''] ?? source ?? 'Abuse pattern'
  const expiresStr = expiresAt
    ? new Date(expiresAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : '24 hours'
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>Auto-ban placed on {bannedEmail || 'a user'} — {label}</Preview>
      <Body style={main}>
        <Container style={container}>
          <Heading style={h1}>⚠️ Auto-ban placed</Heading>
          <Text style={text}>
            {SITE_NAME} automatically banned a user for 24 hours after detecting abuse.
            Review the details below — if this is a false positive, you can lift the ban from the admin panel.
          </Text>

          <Section style={card}>
            <Text style={row}><strong>Name:</strong> {bannedName || '—'}</Text>
            <Text style={row}><strong>Email:</strong> {bannedEmail || '—'}</Text>
            <Text style={row}><strong>Trigger:</strong> {label}</Text>
            <Text style={row}><strong>Reason:</strong> {reason || '—'}</Text>
            <Text style={row}><strong>Ban expires:</strong> {expiresStr}</Text>
            {signals && Object.keys(signals).length > 0 && (
              <Text style={signalsBox}>
                <strong>Signals:</strong>{' '}
                {Object.entries(signals).map(([k, v]) => `${k}=${String(v)}`).join(', ')}
              </Text>
            )}
          </Section>

          <Button style={button} href={ADMIN_URL}>
            Open admin panel
          </Button>

          <Text style={footer}>
            You're receiving this because you have admin or super-admin access in {SITE_NAME}.
          </Text>
        </Container>
      </Body>
    </Html>
  )
}

export const template = {
  component: AutoBanAlertEmail,
  subject: (d: Record<string, any>) => `⚠️ Auto-ban placed on ${d?.bannedEmail || 'user'}`,
  displayName: 'Admin · Auto-ban alert',
  previewData: {
    bannedEmail: 'spammer@example.com',
    bannedName: 'Test User',
    reason: 'Rapid-fire trading: 15 trades in 30 seconds',
    source: 'rapid_trades',
    signals: { trades_30s: 15, last_symbol: 'RELIANCE.NS' },
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
  },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif' }
const container = { padding: '24px 28px', maxWidth: '560px' }
const h1 = { fontSize: '22px', fontWeight: 'bold' as const, color: '#7f1d1d', margin: '0 0 14px' }
const text = { fontSize: '14px', color: '#4a5a66', lineHeight: '1.55', margin: '0 0 22px' }
const card = {
  backgroundColor: '#fef2f2',
  border: '1px solid #fecaca',
  borderRadius: '10px',
  padding: '16px 18px',
  margin: '0 0 22px',
}
const row = { fontSize: '13px', color: '#3a4a55', lineHeight: '1.7', margin: '0 0 4px' }
const signalsBox = { fontSize: '12px', color: '#6b7280', lineHeight: '1.6', margin: '10px 0 0', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }
const button = {
  backgroundColor: '#0f172a',
  color: '#ffffff',
  fontSize: '14px',
  fontWeight: 'bold' as const,
  borderRadius: '8px',
  padding: '12px 22px',
  textDecoration: 'none',
  display: 'inline-block',
}
const footer = { fontSize: '11px', color: '#9aa4ad', margin: '24px 0 0' }
