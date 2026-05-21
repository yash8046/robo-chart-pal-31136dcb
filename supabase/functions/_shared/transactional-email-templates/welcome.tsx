/// <reference types="npm:@types/react@18.3.1" />
import * as React from 'npm:react@18.3.1'
import {
  Body, Button, Container, Head, Heading, Html, Preview, Section, Text,
} from 'npm:@react-email/components@0.0.22'
import type { TemplateEntry } from './registry.ts'

const SITE_NAME = 'Algo Insight'
const SITE_URL = 'https://www.algoinsight.in'

interface WelcomeEmailProps {
  name?: string
}

const WelcomeEmail = ({ name }: WelcomeEmailProps) => (
  <Html lang="en" dir="ltr">
    <Head />
    <Preview>Welcome to {SITE_NAME} — your paper trading account is ready</Preview>
    <Body style={main}>
      <Container style={container}>
        <Heading style={h1}>
          {name ? `Welcome, ${name}!` : 'Welcome to Algo Insight!'}
        </Heading>
        <Text style={text}>
          Your account is verified and ready. You've been credited with{' '}
          <strong>₹10,00,000 in virtual capital</strong> to practice trading
          stocks, crypto, and SIPs — with zero real-money risk.
        </Text>

        <Section style={card}>
          <Text style={cardTitle}>Start in 60 seconds</Text>
          <Text style={cardText}>• Place your first paper trade on any NSE stock or crypto pair</Text>
          <Text style={cardText}>• Unlock AI Insights on charts and patterns</Text>
          <Text style={cardText}>• Build & backtest your own strategy</Text>
          <Text style={cardText}>• Track your performance with live P&L</Text>
        </Section>

        <Button style={button} href={SITE_URL}>
          Open Algo Insight
        </Button>

        <Text style={disclaimer}>
          Algo Insight is for education and paper trading only. We never
          provide investment advice, recommendations, or profit guarantees.
        </Text>
        <Text style={footer}>
          Questions? Just reply to this email and we'll help out.
        </Text>
      </Container>
    </Body>
  </Html>
)

export const template = {
  component: WelcomeEmail,
  subject: 'Welcome to Algo Insight — ₹10,00,000 paper capital is ready',
  displayName: 'Welcome email',
  previewData: { name: 'Aarav' },
} satisfies TemplateEntry

const main = { backgroundColor: '#ffffff', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif' }
const container = { padding: '24px 28px', maxWidth: '560px' }
const h1 = { fontSize: '24px', fontWeight: 'bold' as const, color: '#0b1d2a', margin: '0 0 18px' }
const text = { fontSize: '14px', color: '#4a5a66', lineHeight: '1.55', margin: '0 0 22px' }
const card = {
  backgroundColor: '#f5fbfa',
  border: '1px solid #d6efea',
  borderRadius: '10px',
  padding: '18px 20px',
  margin: '0 0 24px',
}
const cardTitle = { fontSize: '13px', fontWeight: 'bold' as const, color: 'hsl(172, 66%, 28%)', margin: '0 0 10px', textTransform: 'uppercase' as const, letterSpacing: '0.4px' }
const cardText = { fontSize: '13px', color: '#3a4a55', lineHeight: '1.6', margin: '0 0 4px' }
const button = {
  backgroundColor: 'hsl(172, 66%, 34%)',
  color: '#ffffff',
  fontSize: '14px',
  fontWeight: 'bold' as const,
  borderRadius: '8px',
  padding: '12px 22px',
  textDecoration: 'none',
  display: 'inline-block',
}
const disclaimer = { fontSize: '11px', color: '#9aa4ad', lineHeight: '1.5', margin: '28px 0 12px', fontStyle: 'italic' as const }
const footer = { fontSize: '12px', color: '#9aa4ad', margin: '0' }
