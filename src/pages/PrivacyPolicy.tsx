import TopBar from '@/components/TopBar';
import DesktopLayout from '@/components/DesktopLayout';
import { Shield, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { isAppleStore } from '@/lib/appleBillingService';

export default function PrivacyPolicy() {
  return (
    <DesktopLayout>
      <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
        <div className="md:hidden"><TopBar /></div>
        <div className="flex-1 overflow-y-auto scrollbar-thin">
          <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-6 pb-[calc(6rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center gap-3">
              <Link aria-label="Back" to="/" className="p-1.5 rounded-md hover:bg-accent text-muted-foreground transition-colors">
                <ArrowLeft className="w-4 h-4" />
              </Link>
              <Shield className="w-5 h-5 text-primary" />
              <h1 className="text-xl font-bold text-foreground">Privacy Policy</h1>
            </div>
            <p className="text-xs text-muted-foreground">Last updated: December 26, 2026</p>

            <div className="bg-card rounded-lg border border-border p-5 sm:p-6 space-y-5 text-sm text-muted-foreground leading-relaxed">
              <Section title="1. Who we are">
                <p>Algo Insight ("we", "us") is a paper-trading and observational market-analysis app. We do not handle real money, do not execute real trades, and are not a SEBI/SEC registered investment adviser. This policy explains what data we collect, how we store it, who we share it with, and how you can delete it.</p>
              </Section>

              <Section title="2. Information we collect">
                <p>When you create an account and use Algo Insight, we collect:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li><strong className="text-foreground">Account data:</strong> email address, display name and (if you sign in with Google) profile photo URL. If you use <strong className="text-foreground">Sign in with Apple</strong> and choose "Hide My Email", we only ever receive Apple's private relay address, and we store your name only if Apple shares it on first sign-in.</li>
                  <li><strong className="text-foreground">Device & push tokens:</strong> Firebase Cloud Messaging (FCM) token — on iPhone and iPad this is backed by an Apple Push Notification service (APNs) token — plus platform, app version, time zone and selected market region.</li>
                  <li><strong className="text-foreground">Paper-trading data:</strong> simulated positions, orders (market, limit, bracket), trade history, virtual cash balance, SIP plans and any chart drawings, indicators and watchlist favorites you save.</li>
                  <li><strong className="text-foreground">Gamification data:</strong> XP, level, streaks, achievements.</li>
                  <li><strong className="text-foreground">AI usage:</strong> the symbol/timeframe you ran an AI analysis on, prompt/response token counts, latency and credit deductions. We do <em>not</em> store the raw prompt text or AI response body server-side beyond a short-lived 10-minute cache used to avoid duplicate charges.</li>
                  <li><strong className="text-foreground">Ad events:</strong> ad impression and reward events from our ad partners (no advertising identifier is logged on our servers). To choose, show and measure ads and to prevent fraud, the partners listed in section 5 collect data directly from your device: advertising identifier, IP address and the approximate location it gives, device and app information, and how you interact with an ad. On Android you can reset or delete your advertising ID in the system settings. On iOS we ask for permission through Apple's App Tracking Transparency prompt; if you decline, ads are served non-personalised and your advertising identifier (IDFA) is not used.</li>
                  <li><strong className="text-foreground">Payment records:</strong> {isAppleStore() ? 'Apple App Store / StoreKit' : 'Razorpay (web), Google Play (Android) or Apple App Store / StoreKit (iOS)'} transaction ID, product ID, amount, currency and status. Purchases on iPhone and iPad are processed entirely by Apple — we never see your card, UPI, Apple Pay or bank credentials.</li>
                  <li><strong className="text-foreground">Diagnostics & analytics:</strong> anonymized page views, crash reports and basic device info (OS version, screen size) via Firebase Analytics & Crashlytics.</li>
                  <li><strong className="text-foreground">Abuse signals:</strong> hashed IP, hashed user-agent and country code stored against rate-limit and fraud-prevention logs.</li>
                </ul>
              </Section>

              <Section title="3. Where your data is stored">
                <ul className="list-disc list-inside space-y-1 text-xs">
                  <li><strong className="text-foreground">Cloud database & auth:</strong> Lovable Cloud (Supabase, hosted on AWS in the EU / US regions).</li>
                  <li><strong className="text-foreground">Push delivery:</strong> Google Firebase Cloud Messaging, and Apple Push Notification service (APNs) for iPhone and iPad.</li>
                  <li><strong className="text-foreground">On your device:</strong> chart drawings, watchlist favourites, pinned tools, recently viewed symbols and cached price data live in browser <code>localStorage</code> / app storage and never leave the device.</li>
                </ul>
                <p className="mt-2">All server traffic is encrypted in transit (TLS 1.2+) and at rest. Row-Level Security policies ensure one user can never read another user's records.</p>
              </Section>

              <Section title="4. How long we keep it">
                <ul className="list-disc list-inside space-y-1 text-xs">
                  <li>Account, paper-trading and gamification data — until you delete your account.</li>
                  <li>AI usage logs — 90 days (then auto-purged).</li>
                  <li>Ad-event logs — 30 days.</li>
                  <li>Cached market data & AI insights — ≤ 24 hours.</li>
                  <li>Abuse / rate-limit logs — 30 days.</li>
                  <li>Payment records — 7 years (retained anonymized after account deletion to meet SEBI/RBI bookkeeping rules).</li>
                </ul>
              </Section>

              <Section title="5. Who we share it with">
                <p>We share the minimum required data with the following processors:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li><strong className="text-foreground">AI providers</strong> (Google Gemini, OpenAI) — only the OHLC/indicator snapshot needed to generate the chart analysis. Requests are sent server-to-server through our edge functions.</li>
                  <li><strong className="text-foreground">Public market-data providers</strong> — anonymous symbol/timeframe lookups for quotes, charts and fundamentals (no personal data is sent).</li>
                  <li><strong className="text-foreground">{isAppleStore() ? 'Apple App Store' : 'Razorpay / Google Play / Apple App Store'}</strong> — payment processing and purchase validation.</li>
                  <li><strong className="text-foreground">Firebase</strong> — push delivery, anonymized analytics and crash reporting.</li>
                  <li><strong className="text-foreground">Google AdMob</strong> — serving banner, native, app-open, interstitial and rewarded ads (<a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" className="text-primary underline">privacy policy</a>).</li>
                  <li><strong className="text-foreground">Meta Audience Network</strong> and <strong className="text-foreground">Unity Ads</strong> — ad partners that bid through AdMob to show an ad (<a href="https://www.facebook.com/privacy/policy/" target="_blank" rel="noopener noreferrer" className="text-primary underline">Meta privacy policy</a>, <a href="https://unity.com/legal/game-player-and-app-user-privacy-policy" target="_blank" rel="noopener noreferrer" className="text-primary underline">Unity privacy policy</a>). They join from January 26, 2027 at the earliest.</li>
                </ul>
                <p className="mt-2">We do not give ad partners your name, email address, practice trades or watchlists.</p>
                <p className="mt-2"><strong className="text-foreground">We never sell, rent, or trade your personal data.</strong></p>
              </Section>

              <Section title="6. Your rights (DPDP Act / GDPR)">
                <p>You can at any time:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li>Access and export the data we hold about you.</li>
                  <li>Correct inaccurate information from <em>Settings → Profile</em>.</li>
                  <li>Withdraw consent for non-essential processing (notifications, analytics) from <em>Settings → Notifications</em>.</li>
                  <li>Delete your account and all associated data — see section 7.</li>
                </ul>
                <p className="mt-2">To make a rights request, email <a href="mailto:hello@algoinsight.in" className="text-primary underline">hello@algoinsight.in</a>. We respond within 30 days.</p>
              </Section>

              <Section title="7. Account & data deletion">
                <p>You can delete your account in two ways:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li><strong className="text-foreground">In-app:</strong> <em>Settings → Profile → Delete account</em>.</li>
                  <li><strong className="text-foreground">By email:</strong> from your registered address to <a href="mailto:hello@algoinsight.in" className="text-primary underline">hello@algoinsight.in</a>.</li>
                </ul>
                <p className="mt-2">When you delete your account we permanently remove, within 30 days:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li>Your authentication record and profile.</li>
                  <li>Paper positions, orders (incl. open limit & bracket orders), trade history and SIP plans.</li>
                  <li>Watchlists, chart drawings, pinned indicators and notification preferences.</li>
                  <li>Device tokens, push subscriptions and gamification progress.</li>
                </ul>
                <p className="mt-2">We retain — in anonymised form, with no link back to you — aggregated AI-usage counters and payment records required for audit and tax purposes under SEBI / RBI / GST rules.</p>
              </Section>

              <Section title="8. No real financial data">
                <p>Algo Insight never collects bank account numbers, card details, brokerage credentials or any real holdings. All "trading" inside the app is paper-trading with virtual currency. Even our paid plans never grant access to a real brokerage.</p>
              </Section>

              <Section title={isAppleStore() ? '9. Subscriptions on the App Store' : '9. Subscriptions on the App Store & Google Play'}>
                <p>Plans and credit packs bought inside the iPhone or iPad app are billed by Apple through your Apple Account. You can view, change or cancel them in <em>Settings → [your name] → Subscriptions</em> on your device; refunds are handled by Apple, not by us.{!isAppleStore() && ' Purchases made on Android are managed the same way through Google Play, and web purchases through Razorpay.'} We only store the transaction record needed to unlock your plan.</p>
              </Section>

              <Section title="10. Children">
                <p>Algo Insight is for users 18 and older. We do not knowingly collect data from minors. If you believe a minor has registered, email us and we will delete the account.</p>
              </Section>

              <Section title="11. Cookies & local storage">
                <p>On the web build we use a single first-party session cookie for sign-in and browser <code>localStorage</code> for your preferences (theme, watchlist, drawings). We do not use third-party tracking cookies.</p>
              </Section>

              <Section title="12. International transfers">
                <p>Your data may be processed in the EU, US, or India depending on the cloud region of the service handling the request. All processors are bound by Standard Contractual Clauses or equivalent.</p>
              </Section>

              <Section title="13. Changes to this policy">
                <p>If we materially change this policy we will notify you via an in-app banner and (for opted-in users) an email at least 30 days before the change takes effect. The "Last updated" date at the top of this page reflects the most recent change.</p>
              </Section>

              <Section title="14. Contact">
                <p>Questions? Email <a href="mailto:hello@algoinsight.in" className="text-primary underline">hello@algoinsight.in</a>. Grievance officer: Algo Insight Support, Mumbai, India.</p>
              </Section>
            </div>
          </div>
        </div>
      </div>
    </DesktopLayout>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="text-foreground font-semibold mb-2">{title}</h3>
      {children}
    </section>
  );
}
