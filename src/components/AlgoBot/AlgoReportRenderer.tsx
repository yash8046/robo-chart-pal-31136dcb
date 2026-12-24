import { memo, useState } from 'react';
import {
  ChevronDown,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Activity,
  AlertTriangle,
  Sparkles,
  CheckCircle2,
  XCircle,
  Eye,
  Target,
  BarChart3,
  FileText,
  Info,
} from 'lucide-react';

/**
 * Tries to extract a structured report JSON object from the assistant's
 * markdown reply. Returns null when nothing parseable is found, so the
 * caller can fall back to plain Markdown rendering.
 *
 * Accepted shapes:
 *   - The whole reply is a JSON object.
 *   - The reply contains a ```json … ``` fence with the object.
 *   - The reply contains a {…} substring whose JSON parses cleanly.
 */
export function tryParseReport(raw: string): AlgoReport | null {
  if (!raw || raw.length < 20) return null;
  const candidates: string[] = [];
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) candidates.push(trimmed);
  const fence = /```json\s*([\s\S]+?)```/i.exec(raw);
  if (fence?.[1]) candidates.push(fence[1].trim());
  // Last resort: first { … last }
  const first = raw.indexOf('{');
  const last = raw.lastIndexOf('}');
  if (first >= 0 && last > first) candidates.push(raw.slice(first, last + 1));

  for (const c of candidates) {
    try {
      const obj = JSON.parse(c);
      if (obj && typeof obj === 'object' && (obj.title || obj.summary || obj.sections)) {
        return normalize(obj as AlgoReport);
      }
    } catch {}
  }
  return null;
}

export interface AlgoReport {
  title?: string;
  subtitle?: string;
  summary?: string;
  verdict?: 'BULLISH' | 'BEARISH' | 'NEUTRAL' | 'CAUTION' | 'ELEVATED RISK' | string;
  confidence?: number; // 0-100
  riskScore?: number; // 0-100
  riskLevel?: string;
  topConcerns?: string[];
  keyTakeaways?: string[];
  pros?: string[];
  cons?: string[];
  risks?: string[];
  opportunities?: string[];
  categoryScores?: { name: string; score: number; note?: string }[];
  sections?: ReportSection[];
  aiVerdict?: string;
  disclaimer?: string;
}

export interface ReportSection {
  title: string;
  /** Visual treatment hint */
  type?: 'text' | 'bullets' | 'table' | 'signals' | 'warnings';
  icon?: string;
  accent?: 'primary' | 'amber' | 'rose' | 'emerald' | 'sky' | 'violet';
  text?: string;
  bullets?: string[];
  table?: { headers: string[]; rows: string[][] };
  signals?: { label: string; direction?: 'bullish' | 'bearish' | 'neutral'; note?: string }[];
  warnings?: { severity?: 'low' | 'medium' | 'high' | 'extreme'; title: string; note?: string }[];
}

function normalize(r: AlgoReport): AlgoReport {
  // Defensive — older shapes
  if (Array.isArray((r as any).keyFindings) && !r.sections) {
    r.sections = [{ title: 'Key Findings', type: 'bullets', bullets: (r as any).keyFindings }];
  }
  return r;
}

// ────────────────────────────────────────────────────────────────────────────

function AlgoReportRendererImpl({ report }: { report: AlgoReport }) {
  return (
    <div className="space-y-2.5">
      <HeaderCard r={report} />
      {report.summary && (
        <SectionCard title="Executive Summary" icon={<FileText className="w-3.5 h-3.5" />}>
          <p className="text-[13px] leading-[1.5] text-foreground/90">{report.summary}</p>
        </SectionCard>
      )}
      {report.topConcerns?.length ? (
        <SectionCard
          title="Top Concerns"
          accent="amber"
          icon={<AlertTriangle className="w-3.5 h-3.5" />}
        >
          <Bullets items={report.topConcerns} tone="amber" />
        </SectionCard>
      ) : null}
      {report.categoryScores?.length ? (
        <SectionCard title="Category Scores" icon={<BarChart3 className="w-3.5 h-3.5" />}>
          <div className="space-y-2">
            {report.categoryScores.map((c) => (
              <ScoreBar key={c.name} {...c} />
            ))}
          </div>
        </SectionCard>
      ) : null}

      {report.sections?.map((s, i) => (
        <ExpandableSection key={i} section={s} defaultOpen={i < 2} />
      ))}

      <ProsConsBlock pros={report.pros} cons={report.cons} />
      {report.risks?.length || report.opportunities?.length ? (
        <RisksOppsBlock risks={report.risks} opportunities={report.opportunities} />
      ) : null}

      {report.keyTakeaways?.length ? (
        <SectionCard
          title="Key Takeaways"
          accent="primary"
          icon={<Sparkles className="w-3.5 h-3.5" />}
        >
          <Bullets items={report.keyTakeaways} tone="primary" />
        </SectionCard>
      ) : null}

      {report.aiVerdict && (
        <SectionCard title="AI Verdict" accent="violet" icon={<Eye className="w-3.5 h-3.5" />}>
          <p className="text-[13px] leading-[1.55] text-foreground/95">{report.aiVerdict}</p>
        </SectionCard>
      )}

      <div className="text-[10px] text-muted-foreground italic px-1 pt-0.5">
        {report.disclaimer ||
          'AI Insight — observational and educational only. Not investment advice.'}
      </div>
    </div>
  );
}

export const AlgoReportRenderer = memo(AlgoReportRendererImpl);
export default AlgoReportRenderer;

// ── Header ─────────────────────────────────────────────────────────────────

function HeaderCard({ r }: { r: AlgoReport }) {
  const verdict = (r.verdict || '').toUpperCase();
  const vTone = verdict.includes('BULL')
    ? 'emerald'
    : verdict.includes('BEAR') || verdict.includes('RISK') || verdict.includes('CAUTION')
    ? 'rose'
    : 'sky';
  const showRisk = typeof r.riskScore === 'number';
  const showConf = typeof r.confidence === 'number';

  return (
    <div className="rounded-2xl border border-border/60 bg-gradient-to-br from-card via-card to-card/70 px-3 py-3 shadow-sm">
      <div className="flex items-start gap-2">
        <div className="w-8 h-8 rounded-xl bg-primary/15 border border-primary/30 flex items-center justify-center shrink-0">
          <ShieldAlert className="w-4 h-4 text-primary" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
            Algo Insight Report
          </div>
          <div className="text-[15px] font-bold text-foreground leading-tight truncate">
            {r.title || 'Research Report'}
          </div>
          {r.subtitle && (
            <div className="text-[11px] text-muted-foreground truncate">{r.subtitle}</div>
          )}
        </div>
      </div>

      {(verdict || showRisk || showConf) && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {verdict && <VerdictChip verdict={verdict} tone={vTone} />}
          {showRisk && <RiskBadge score={r.riskScore!} level={r.riskLevel} />}
          {showConf && <ConfidenceBadge confidence={r.confidence!} />}
        </div>
      )}
    </div>
  );
}

function VerdictChip({ verdict, tone }: { verdict: string; tone: string }) {
  const cls =
    tone === 'emerald'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
      : tone === 'rose'
      ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30'
      : 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30';
  const Icon = verdict.includes('BULL')
    ? TrendingUp
    : verdict.includes('BEAR') || verdict.includes('RISK')
    ? TrendingDown
    : Activity;
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-bold ${cls}`}>
      <Icon className="w-3 h-3" />
      {verdict}
    </span>
  );
}

function RiskBadge({ score, level }: { score: number; level?: string }) {
  const tone = score >= 80 ? 'rose' : score >= 60 ? 'amber' : score >= 40 ? 'sky' : 'emerald';
  const cls = {
    rose: 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30',
    amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
    sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30',
    emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-bold ${cls}`}>
      <AlertTriangle className="w-3 h-3" />
      Risk {Math.round(score)}/100{level ? ` · ${level}` : ''}
    </span>
  );
}

function ConfidenceBadge({ confidence }: { confidence: number }) {
  const tone = confidence >= 75 ? 'emerald' : confidence >= 50 ? 'sky' : 'amber';
  const cls = {
    emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30',
    sky: 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30',
    amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30',
  }[tone];
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-bold ${cls}`}>
      <Target className="w-3 h-3" />
      {Math.round(confidence)}% confidence
    </span>
  );
}

// ── Cards ──────────────────────────────────────────────────────────────────

function SectionCard({
  title,
  icon,
  accent,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  accent?: 'primary' | 'amber' | 'rose' | 'emerald' | 'sky' | 'violet';
  children: React.ReactNode;
}) {
  const accentBar = {
    primary: 'bg-primary',
    amber: 'bg-amber-400',
    rose: 'bg-rose-400',
    emerald: 'bg-emerald-400',
    sky: 'bg-sky-400',
    violet: 'bg-violet-400',
  }[accent || 'primary'];
  return (
    <div className="rounded-xl border border-border/60 bg-card/70 overflow-hidden">
      <div className="flex items-stretch">
        <span className={`w-[3px] ${accentBar} shrink-0`} />
        <div className="flex-1 px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-foreground/80 mb-1.5">
            {icon}
            {title}
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

function ExpandableSection({ section, defaultOpen }: { section: ReportSection; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(!!defaultOpen);
  const accentBar = {
    primary: 'bg-primary',
    amber: 'bg-amber-400',
    rose: 'bg-rose-400',
    emerald: 'bg-emerald-400',
    sky: 'bg-sky-400',
    violet: 'bg-violet-400',
  }[section.accent || 'primary'];
  return (
    <div className="rounded-xl border border-border/60 bg-card/70 overflow-hidden">
      <button
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-stretch text-left"
      >
        <span className={`w-[3px] ${accentBar} shrink-0`} />
        <div className="flex-1 px-3 py-2.5 flex items-center gap-1.5">
          <span className="flex-1 text-[12px] font-semibold uppercase tracking-wide text-foreground/85">
            {section.title}
          </span>
          <ChevronDown
            className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </div>
      </button>
      {open && (
        <div className="px-3 pb-3 pt-0">
          <SectionBody s={section} />
        </div>
      )}
    </div>
  );
}

function SectionBody({ s }: { s: ReportSection }) {
  if (s.type === 'table' && s.table) {
    return (
      <div className="overflow-x-auto rounded-lg border border-border/50">
        <table className="w-full text-[12px]">
          <thead className="bg-muted/40">
            <tr>
              {s.table.headers.map((h) => (
                <th key={h} className="text-left font-semibold px-2 py-1.5 text-foreground/80">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {s.table.rows.map((row, i) => (
              <tr key={i} className="border-t border-border/40">
                {row.map((c, j) => (
                  <td key={j} className="px-2 py-1.5 text-foreground/90">
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (s.type === 'signals' && s.signals) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {s.signals.map((sig, i) => {
          const tone =
            sig.direction === 'bullish'
              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
              : sig.direction === 'bearish'
              ? 'bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-500/30'
              : 'bg-sky-500/15 text-sky-700 dark:text-sky-400 border-sky-500/30';
          return (
            <span key={i} className={`inline-flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] font-semibold ${tone}`}>
              {sig.label}
              {sig.note && <span className="font-normal opacity-80">· {sig.note}</span>}
            </span>
          );
        })}
      </div>
    );
  }
  if (s.type === 'warnings' && s.warnings) {
    return (
      <div className="space-y-1.5">
        {s.warnings.map((w, i) => {
          const tone =
            w.severity === 'extreme' || w.severity === 'high'
              ? 'border-rose-500/40 bg-rose-500/10'
              : w.severity === 'medium'
              ? 'border-amber-500/40 bg-amber-500/10'
              : 'border-sky-500/40 bg-sky-500/10';
          return (
            <div key={i} className={`rounded-lg border px-2.5 py-2 ${tone}`}>
              <div className="text-[12px] font-semibold text-foreground">{w.title}</div>
              {w.note && <div className="text-[11px] text-muted-foreground mt-0.5">{w.note}</div>}
            </div>
          );
        })}
      </div>
    );
  }
  if (s.bullets?.length || s.type === 'bullets') {
    return <Bullets items={s.bullets || []} />;
  }
  return <p className="text-[13px] leading-[1.55] text-foreground/90 whitespace-pre-wrap">{s.text}</p>;
}

function Bullets({ items, tone }: { items: string[]; tone?: 'primary' | 'amber' | 'rose' }) {
  const dot = {
    primary: 'bg-primary',
    amber: 'bg-amber-400',
    rose: 'bg-rose-400',
  }[tone || 'primary'];
  return (
    <ul className="space-y-1.5">
      {items.map((it, i) => (
        <li key={i} className="flex gap-2 text-[12.5px] leading-[1.5] text-foreground/90">
          <span className={`mt-[7px] w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
          <span>{it}</span>
        </li>
      ))}
    </ul>
  );
}

function ProsConsBlock({ pros, cons }: { pros?: string[]; cons?: string[] }) {
  if (!pros?.length && !cons?.length) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {pros?.length ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400 mb-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> Pros
          </div>
          <ul className="space-y-1">
            {pros.map((p, i) => (
              <li key={i} className="text-[12px] text-foreground/90 leading-[1.45]">• {p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {cons?.length ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700 dark:text-rose-400 mb-1.5">
            <XCircle className="w-3.5 h-3.5" /> Cons
          </div>
          <ul className="space-y-1">
            {cons.map((p, i) => (
              <li key={i} className="text-[12px] text-foreground/90 leading-[1.45]">• {p}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function RisksOppsBlock({ risks, opportunities }: { risks?: string[]; opportunities?: string[] }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {risks?.length ? (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400 mb-1.5">
            <AlertTriangle className="w-3.5 h-3.5" /> Risks
          </div>
          <ul className="space-y-1">
            {risks.map((p, i) => (
              <li key={i} className="text-[12px] text-foreground/90 leading-[1.45]">• {p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {opportunities?.length ? (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-400 mb-1.5">
            <Info className="w-3.5 h-3.5" /> Opportunities
          </div>
          <ul className="space-y-1">
            {opportunities.map((p, i) => (
              <li key={i} className="text-[12px] text-foreground/90 leading-[1.45]">• {p}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function ScoreBar({ name, score, note }: { name: string; score: number; note?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(score)));
  const tone =
    pct >= 80 ? 'bg-rose-400' : pct >= 60 ? 'bg-amber-400' : pct >= 40 ? 'bg-sky-400' : 'bg-emerald-400';
  return (
    <div>
      <div className="flex items-center justify-between text-[11.5px] mb-1">
        <span className="text-foreground/85 font-medium">{name}</span>
        <span className="text-foreground/70 font-mono">{pct}/100</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted/60 overflow-hidden">
        <div className={`h-full ${tone} rounded-full`} style={{ width: `${pct}%` }} />
      </div>
      {note && <div className="text-[10.5px] text-muted-foreground mt-0.5">{note}</div>}
    </div>
  );
}
