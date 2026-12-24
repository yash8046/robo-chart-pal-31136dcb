import TopBar from '@/components/TopBar';
import DesktopLayout from '@/components/DesktopLayout';
import { FileText, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { isAppleStore } from '@/lib/appleBillingService';

export default function TermsOfService() {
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
              <FileText className="w-5 h-5 text-primary" />
              <h1 className="text-xl font-bold text-foreground">Terms of Service</h1>
            </div>
            <p className="text-xs text-muted-foreground">Last updated: June 2, 2026</p>

            <div className="bg-card rounded-lg border border-border p-5 sm:p-6 space-y-5 text-sm text-muted-foreground leading-relaxed">
              <Section title="1. Acceptance">
                <p>By creating an Algo Insight account or otherwise using the app, you agree to these Terms of Service and our Privacy Policy. If you do not agree, do not use the service.</p>
              </Section>

              <Section title="2. What Algo Insight is">
                <p>Algo Insight is an <strong className="text-foreground">educational paper-trading and observational market-analysis</strong> app. It provides:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li>Simulated trading (market, limit and bracket orders) with virtual currency only.</li>
                  <li>Charts, indicators, drawings and backtesting for educational purposes.</li>
                  <li>AI-generated <em>observational</em> commentary labelled "AI Insight".</li>
                  <li>Watchlists, alerts and gamified learning content.</li>
                </ul>
              </Section>

              <Section title="3. Not investment advice (SEBI / SEC)">
                <p className="font-semibold text-warning">Algo Insight is not registered as an investment adviser or research analyst with SEBI, the SEC, or any other regulator. Nothing in the app constitutes investment advice, a recommendation, or a solicitation to buy or sell any security or crypto asset.</p>
                <p className="mt-2">All AI Insights and technical summaries are observational and may be wrong. Always do your own research and consult a qualified, licensed adviser before acting in real markets.</p>
              </Section>

              <Section title="4. Eligibility & account">
                <ul className="list-disc list-inside space-y-1 text-xs">
                  <li>You must be at least 18 years old.</li>
                  <li>One account per person. Provide accurate information.</li>
                  <li>You are responsible for keeping your credentials secure and for all activity under your account.</li>
                </ul>
              </Section>

              <Section title="5. Paper-trading only">
                <ul className="list-disc list-inside space-y-1 text-xs">
                  <li>All positions, orders and balances are virtual. No real money is held, transferred or invested.</li>
                  <li>Virtual currency, virtual P&amp;L and any in-app rewards have <strong className="text-foreground">no monetary value</strong> and cannot be redeemed for cash.</li>
                  <li>Simulated results ignore real-world frictions (slippage, partial fills, latency) and do not predict real returns.</li>
                </ul>
              </Section>

              <Section title="6. Credits & paid plans">
                <ul className="list-disc list-inside space-y-1 text-xs">
                  <li>Free credits are granted daily for AI-powered features and expire per the rules shown in <em>Credits</em>.</li>
                  <li>Paid plans and credit top-ups are processed by {isAppleStore() ? 'Apple through your Apple Account' : 'Razorpay (web), Google Play (Android) or Apple (iPhone and iPad)'}. We never receive your card or bank details.</li>
                  <li>Subscriptions auto-renew until cancelled in the respective billing portal.</li>
                  <li>Refunds: {isAppleStore()
                    ? 'App Store purchases are refunded by Apple under its refund policy.'
                    : "Google Play purchases follow Google's refund policy and App Store purchases follow Apple's. Razorpay purchases are refundable within 7 days if the feature was not used; thereafter only for billing errors."}</li>
                  <li>Credits and virtual currency are non-refundable and non-transferable.</li>
                </ul>
              </Section>

              <Section title="7. Acceptable use">
                <p>You agree not to:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li>Scrape, mirror or resell market data, AI output or any other content from the app.</li>
                  <li>Reverse-engineer, decompile or attempt to extract our AI prompts or model weights.</li>
                  <li>Abuse free credits, rewarded ads or referrals via multiple accounts, scripts or emulators.</li>
                  <li>Use the service to provide investment advice to third parties.</li>
                  <li>Use the service in violation of any applicable law or regulation.</li>
                </ul>
              </Section>

              <Section title="8. AI output">
                <p>AI Insights are probabilistic, best-effort outputs of large language models. They may be inaccurate, outdated, biased, or hallucinated. You accept full responsibility for any decision you make after reading them.</p>
              </Section>

              <Section title="9. Your data & deletion">
                <p>How we collect, store, share and delete your data is described in our <Link to="/privacy" className="text-primary underline">Privacy Policy</Link>. You can delete your account at any time from <em>Settings → Profile → Delete account</em>; we remove your personal data within 30 days, subject to the legal retention exceptions described in the Privacy Policy.</p>
              </Section>

              <Section title="10. Limitation of liability">
                <p>To the maximum extent permitted by law, Algo Insight and its operators are not liable for any direct, indirect, incidental, special or consequential damages arising from:</p>
                <ul className="list-disc list-inside space-y-1 mt-2 text-xs">
                  <li>Reliance on AI Insights, technical summaries or any other content.</li>
                  <li>Real-world financial decisions you make using the app.</li>
                  <li>Inaccurate, delayed or unavailable market data.</li>
                  <li>Service interruptions, data loss or security incidents beyond our reasonable control.</li>
                </ul>
                <p className="mt-2">Our aggregate liability for any claim is capped at the amount you paid us in the 12 months preceding the claim (or ₹0 for free-tier users).</p>
              </Section>

              <Section title="11. Disclaimer of warranties">
                <p>The service is provided <strong className="text-foreground">"as is"</strong> and <strong className="text-foreground">"as available"</strong>, without warranties of any kind, express or implied, including fitness for a particular purpose, accuracy or non-infringement.</p>
              </Section>

              <Section title="12. Termination">
                <p>We may suspend or terminate your account for breach of these Terms, suspected fraud or abuse, or where required by law. You may stop using the service and delete your account at any time.</p>
              </Section>

              <Section title="13. Changes">
                <p>We may update these Terms. For material changes we will notify you via an in-app banner and (for opted-in users) email at least 30 days in advance. Continued use after the effective date constitutes acceptance.</p>
              </Section>

              <Section title="14. Governing law">
                <p>These Terms are governed by the laws of India. Courts in Mumbai have exclusive jurisdiction over any dispute.</p>
              </Section>

              <Section title="15. Contact">
                <p>Questions about these Terms: <a href="mailto:hello@algoinsight.in" className="text-primary underline">hello@algoinsight.in</a>.</p>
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
