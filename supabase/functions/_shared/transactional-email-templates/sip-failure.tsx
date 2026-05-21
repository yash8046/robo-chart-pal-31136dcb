/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Html, Preview, Section, Text,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Algo Insight'

interface Props {
  userName?: string
  symbol?: string
  amount?: number
  reason?: string
}

const fmtINR = (n?: number) => n == null ? '' : `₹${Number(n).toLocaleString('en-IN')}`

const Row = ({ k, v }: { k: string; v: string }) => (
  <Section style={row}>
    <table style={{ width: '100%' }}>
      <tbody>
        <tr>
          <td style={rowKey}>{k}</td>
          <td style={rowVal}>{v}</td>
        </tr>
      </tbody>
    </table>
  </Section>
)

const SipFailureEmail = ({ userName, symbol, amount, reason }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your SIP for {symbol || 'your asset'} could not be processed</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>{SITE_NAME}</Text>
        <Heading style={h1}>SIP could not be processed</Heading>
        <Text style={text}>Hi {userName || 'there'},</Text>
        <Text style={text}>
          Your scheduled SIP for <strong>{(symbol || '').toUpperCase()}</strong> could not be executed today.
        </Text>

        <Section style={card}>
          <Row k="Asset" v={(symbol || '').toUpperCase()} />
          <Row k="Amount" v={fmtINR(amount)} />
          <Row k="Reason" v={reason || 'Unknown error'} />
        </Section>

        <Text style={text}>No funds were deducted. The SIP remains active and will retry on the next scheduled date.</Text>
        <Text style={footer}>Educational paper-trading simulation. Not investment advice.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: SipFailureEmail,
  subject: 'SIP could not be processed',
  displayName: 'SIP failure',
  previewData: { userName: 'Aarav', symbol: 'RELIANCE', amount: 5000, reason: 'Insufficient balance' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px' }
const brand = { fontSize: '12px', fontWeight: 700 as const, letterSpacing: '2px', textTransform: 'uppercase' as const, color: '#0891b2', margin: '0 0 12px' }
const h1 = { fontSize: '20px', fontWeight: 700 as const, color: '#0c4a6e', margin: '0 0 18px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 16px' }
const card = { border: '1px solid #e5e7eb', borderRadius: '10px', padding: '6px 16px', margin: '0 0 22px' }
const row = { borderBottom: '1px solid #f1f3f5', padding: '0' }
const rowKey = { color: '#6b7280', fontSize: '13px', padding: '12px 0', textAlign: 'left' as const }
const rowVal = { color: '#0c4a6e', fontSize: '13px', fontWeight: 600 as const, padding: '12px 0', textAlign: 'right' as const }
const footer = { fontSize: '11px', color: '#9ca3af', lineHeight: '1.5', margin: '24px 0 0' }
