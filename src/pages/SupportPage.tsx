import TopBar from '@/components/TopBar';
import DesktopLayout from '@/components/DesktopLayout';
import { LifeBuoy, ArrowLeft, Mail, ShieldCheck, CreditCard, Bug, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { isAppleStore } from '@/lib/appleBillingService';
import { useAuth } from '@/contexts/AuthContext';
import DeleteAccountSection from '@/components/settings/DeleteAccountSection';

const SUPPORT_EMAIL = 'hello@algoinsight.in';

export default function SupportPage() {
  const { user, isGuest } = useAuth();
  const signedIn = !!user && !isGuest;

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
              <LifeBuoy className="w-5 h-5 text-primary" />
              <h1 className="text-xl font-bold text-foreground">Support</h1>
            </div>

            <div className="bg-card rounded-lg border border-border p-5 sm:p-6 space-y-4">
              <p className="text-sm text-muted-foreground leading-relaxed">
                Need help with Algo Insight? Write to us and we usually reply within 1–2 business days.
              </p>
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90 transition-opacity"
              >
                <Mail className="w-4 h-4" />
                {SUPPORT_EMAIL}
              </a>
            </div>

            <div className="bg-card rounded-lg border border-border p-5 sm:p-6 space-y-5 text-sm text-muted-foreground leading-relaxed">
              <Section icon={<CreditCard className="w-4 h-4 text-primary" />} title="Credits, plans & billing">
                <p>Tell us your registered email, the plan or credit pack you bought, {isAppleStore() ? '' : 'the store (Google Play or App Store) '}and the order/transaction ID. We can restore purchases and fix credit balances from our side.</p>
              </Section>

              <Section icon={<Bug className="w-4 h-4 text-primary" />} title="Report a bug">
                <p>Include your device model, OS version, app version and what you were doing when it happened. A screenshot or screen recording helps a lot.</p>
              </Section>

              <Section icon={<ShieldCheck className="w-4 h-4 text-primary" />} title="Account, data & privacy">
                <p>
                  Requests to export or delete your data must come from your registered email address. See our{' '}
                  <Link to="/privacy" className="text-primary underline">Privacy Policy</Link> for details, and our{' '}
                  <Link to="/terms" className="text-primary underline">Terms of Service</Link> for the rules of use.
                </p>
              </Section>

            <div className="bg-card rounded-lg border border-border p-5 sm:p-6">
              <Section icon={<Trash2 className="w-4 h-4 text-loss" />} title="Delete your account">
                {signedIn ? (
                  <p>
                    You can permanently delete your Algo Insight account and all associated data (profile,
                    watchlists, simulated portfolio, trade history, credits and notification settings) using the
                    button below. Deletion happens 30 days after you request it, and signing back in during that
                    window cancels the request.
                  </p>
                ) : (
                  <p>
                    You can permanently delete your Algo Insight account and all associated data. Open the app,
                    sign in, and go to <span className="text-foreground font-semibold">Profile → Settings → Delete
                    account</span>, or sign in below to request deletion from this page. Deletion happens 30 days
                    after you request it, and signing back in during that window cancels the request.
                  </p>
                )}
                {!signedIn && (
                  <Link
                    to="/auth"
                    className="mt-3 inline-flex items-center gap-2 rounded-md border border-loss/40 bg-loss/10 px-4 py-2 text-sm font-semibold text-loss hover:opacity-90 transition-opacity"
                  >
                    <Trash2 className="w-4 h-4" />
                    Sign in to delete your account
                  </Link>
                )}
              </Section>
            </div>

            {signedIn && <DeleteAccountSection />}

              <Section icon={<LifeBuoy className="w-4 h-4 text-primary" />} title="What we cannot help with">
                <p>
                  Algo Insight is an educational paper-trading and observational market-analysis app. We cannot give
                  investment advice, price targets, or recommendations to buy or sell any asset. See the{' '}
                  <Link to="/disclaimer" className="text-primary underline">Disclaimer</Link>.
                </p>
              </Section>
            </div>

            <p className="text-xs text-muted-foreground">
              Grievance officer: Algo Insight Support, Mumbai, India — <a href={`mailto:${SUPPORT_EMAIL}`} className="text-primary underline">{SUPPORT_EMAIL}</a>
            </p>
          </div>
        </div>
      </div>
    </DesktopLayout>
  );
}

function Section({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-foreground font-semibold mb-2 flex items-center gap-2">{icon}{title}</h2>
      {children}
    </section>
  );
}
