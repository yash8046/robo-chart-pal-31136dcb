/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Container, Head, Heading, Hr, Html, Preview, Section, Text,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Algo Insight'

interface Props {
  userName?: string
  symbol?: string
  amount?: number
  startDate?: string
}

function formatINR(amount?: number) {
  if (amount == null) return ''
  return `₹${Number(amount).toLocaleString('en-IN')}`
}

function formatDate(startDate?: string) {
  if (!startDate) return ''
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(startDate)
  if (!m) return startDate
  const [, y, mo, d] = m
  const months = ['January','February','March','April','May','June','July','August','September','October','November','December']
  return `${parseInt(d, 10)} ${months[parseInt(mo, 10) - 1]} ${y}`
}

const SipConfirmationEmail = ({ userName, symbol, amount, startDate }: Props) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Your SIP for {symbol || 'your asset'} is set up</Preview>
    <Body style={main}>
      <Container style={container}>
        <Text style={brand}>{SITE_NAME}</Text>
        <Heading style={h1}>SIP created successfully 🚀</Heading>
        <Text style={text}>Hi {userName || 'there'},</Text>
        <Text style={text}>Your Systematic Investment Plan is active. Here are the details:</Text>

        <Section style={card}>
          <Text style={label}>Investment</Text>
          <Text style={value}>{formatINR(amount)} <span style={valueSub}>/ month</span></Text>
          <Hr style={hr} />
          <Text style={label}>Asset</Text>
          <Text style={value}>{(symbol || '').toUpperCase()}</Text>
          <Hr style={hr} />
          <Text style={label}>Start date</Text>
          <Text style={valueSm}>{formatDate(startDate)}</Text>
        </Section>

        <Text style={text}>You can manage, pause, or stop this SIP anytime from your dashboard.</Text>
        <Text style={footer}>Paper-trading simulation for educational purposes only. Not investment advice.</Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: SipConfirmationEmail,
  subject: 'SIP created successfully',
  displayName: 'SIP confirmation',
  previewData: { userName: 'Aarav', symbol: 'RELIANCE', amount: 5000, startDate: '2026-05-21' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, sans-serif" }
const container = { padding: '32px 24px', maxWidth: '520px' }
const brand = { fontSize: '12px', fontWeight: 700 as const, letterSpacing: '2px', textTransform: 'uppercase' as const, color: '#0891b2', margin: '0 0 12px' }
const h1 = { fontSize: '22px', fontWeight: 700 as const, color: '#0c4a6e', margin: '0 0 20px' }
const text = { fontSize: '14px', color: '#374151', lineHeight: '1.6', margin: '0 0 18px' }
const card = { backgroundColor: '#ecfeff', border: '1px solid #a5f3fc', borderRadius: '12px', padding: '20px', margin: '0 0 24px' }
const label = { fontSize: '11px', fontWeight: 700 as const, letterSpacing: '1.2px', textTransform: 'uppercase' as const, color: '#0e7490', margin: '0 0 4px' }
const value = { fontSize: '24px', fontWeight: 800 as const, color: '#0c4a6e', margin: '0 0 4px' }
const valueSm = { fontSize: '16px', fontWeight: 600 as const, color: '#0c4a6e', margin: '0' }
const valueSub = { fontSize: '13px', fontWeight: 500 as const, color: '#0e7490' }
const hr = { borderColor: '#a5f3fc', margin: '14px 0' }
const footer = { fontSize: '11px', color: '#9ca3af', lineHeight: '1.5', margin: '28px 0 0' }
