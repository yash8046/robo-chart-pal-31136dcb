import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { Loader2, RefreshCw, Save, Bell, Clock } from 'lucide-react';

type Job = {
  jobid: number;
  jobname: string;
  schedule: string;
  active: boolean;
  command: string | null;
  label: string;
  description: string | null;
  category: string;
  managed: boolean;
};

// Cron: minute hour dom month dow
function parseCron(expr: string) {
  const parts = (expr || '').trim().split(/\s+/);
  return {
    minute: parts[0] ?? '0',
    hour: parts[1] ?? '*',
    dom: parts[2] ?? '*',
    month: parts[3] ?? '*',
    dow: parts[4] ?? '*',
  };
}

function buildCron(p: { minute: string; hour: string; dom: string; month: string; dow: string }) {
  return `${p.minute} ${p.hour} ${p.dom} ${p.month} ${p.dow}`.trim();
}

// Expand "3,5,7" or "3-5" or "*/2" or "*" into hour list 0..23 (best-effort, does not handle steps in ranges)
function expandHours(field: string): number[] {
  if (!field || field === '*') return Array.from({ length: 24 }, (_, i) => i);
  const out = new Set<number>();
  for (const part of field.split(',')) {
    if (part.includes('/')) {
      const [base, stepStr] = part.split('/');
      const step = Math.max(1, parseInt(stepStr, 10) || 1);
      const range = base === '*' ? [0, 23] : base.includes('-') ? base.split('-').map(Number) : [Number(base), 23];
      for (let i = range[0]; i <= range[1]; i += step) out.add(i);
    } else if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      for (let i = a; i <= b; i++) out.add(i);
    } else {
      const n = Number(part);
      if (!Number.isNaN(n)) out.add(n);
    }
  }
  return Array.from(out).filter(h => h >= 0 && h <= 23).sort((a, b) => a - b);
}

function hoursToCronField(hours: number[]): string {
  if (!hours.length) return '*';
  if (hours.length === 24) return '*';
  return [...hours].sort((a, b) => a - b).join(',');
}

const DOW_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function expandDow(field: string): number[] {
  if (!field || field === '*') return [0, 1, 2, 3, 4, 5, 6];
  const out = new Set<number>();
  for (const part of field.split(',')) {
    if (part.includes('-')) {
      const [a, b] = part.split('-').map(Number);
      for (let i = a; i <= b; i++) out.add(i);
    } else {
      const n = Number(part);
      if (!Number.isNaN(n)) out.add(n);
    }
  }
  return Array.from(out).sort();
}
function dowToField(dow: number[]): string {
  if (!dow.length) return '*';
  if (dow.length === 7) return '*';
  return [...dow].sort().join(',');
}

// IST = UTC + 5:30
const IST_OFFSET_MIN = 330;

// Convert a UTC cron (hours field + minute) into IST hours + minute
function utcCronToIst(utcHours: number[], utcMinute: number): { hours: number[]; minute: number } {
  const istMinute = ((utcMinute + IST_OFFSET_MIN) % 60 + 60) % 60;
  const hours = utcHours.map(u => {
    const total = u * 60 + utcMinute + IST_OFFSET_MIN;
    return ((Math.floor(total / 60) % 24) + 24) % 24;
  });
  return { hours: Array.from(new Set(hours)).sort((a, b) => a - b), minute: istMinute };
}

// Convert IST hours + minute back to UTC cron
function istToUtcCron(istHours: number[], istMinute: number): { hours: number[]; minute: number } {
  const utcMinute = ((istMinute - IST_OFFSET_MIN) % 60 + 60) % 60;
  const hours = istHours.map(h => {
    const total = h * 60 + istMinute - IST_OFFSET_MIN;
    return ((Math.floor(total / 60) % 24) + 24) % 24;
  });
  return { hours: Array.from(new Set(hours)).sort((a, b) => a - b), minute: utcMinute };
}

function fmtTime(h: number, m: number): string {
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// Compress sorted hour list into ranges, e.g. [9,10,11,15] → "9-11, 15"
function compressHours(hours: number[]): string {
  if (!hours.length) return '—';
  const sorted = [...hours].sort((a, b) => a - b);
  const out: string[] = [];
  let start = sorted[0], prev = sorted[0];
  for (let i = 1; i <= sorted.length; i++) {
    const cur = sorted[i];
    if (cur !== prev + 1) {
      out.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = cur;
    }
    prev = cur;
  }
  return out.join(', ');
}

const DOW_FULL = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dowSummary(dow: number[]): string {
  if (dow.length === 7) return 'every day';
  if (dow.length === 5 && [1,2,3,4,5].every(d => dow.includes(d))) return 'Mon–Fri';
  if (dow.length === 2 && dow.includes(0) && dow.includes(6)) return 'Sat–Sun';
  return dow.map(d => DOW_FULL[d]).join(', ');
}


export default function AdminNotificationsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  // hours + minute are stored in IST in the draft; converted to UTC on save.
  const [drafts, setDrafts] = useState<Record<string, { hours: number[]; dow: number[]; minute: string; active: boolean }>>({});
  const [saving, setSaving] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_list_notification_jobs' as any);
    if (error) {
      toast.error(error.message);
    } else {
      const list = (data ?? []) as Job[];
      setJobs(list);
      const next: typeof drafts = {};
      for (const j of list) {
        const p = parseCron(j.schedule);
        const utcHours = expandHours(p.hour);
        const utcMinute = parseInt(p.minute, 10);
        if (Number.isFinite(utcMinute)) {
          const ist = utcCronToIst(utcHours, utcMinute);
          next[j.jobname] = {
            hours: ist.hours,
            dow: expandDow(p.dow),
            minute: String(ist.minute),
            active: j.active,
          };
        } else {
          // Non-numeric minute (e.g. "*"), keep raw and show UTC hours as-is
          next[j.jobname] = {
            hours: utcHours,
            dow: expandDow(p.dow),
            minute: p.minute,
            active: j.active,
          };
        }
      }
      setDrafts(next);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const grouped = useMemo(() => {
    const map: Record<string, Job[]> = {};
    for (const j of jobs) (map[j.category] ||= []).push(j);
    return map;
  }, [jobs]);

  const toggleHour = (jobname: string, h: number) => {
    setDrafts(d => {
      const cur = d[jobname];
      if (!cur) return d;
      const set = new Set(cur.hours);
      set.has(h) ? set.delete(h) : set.add(h);
      return { ...d, [jobname]: { ...cur, hours: Array.from(set).sort((a, b) => a - b) } };
    });
  };
  const toggleDow = (jobname: string, w: number) => {
    setDrafts(d => {
      const cur = d[jobname];
      if (!cur) return d;
      const set = new Set(cur.dow);
      set.has(w) ? set.delete(w) : set.add(w);
      return { ...d, [jobname]: { ...cur, dow: Array.from(set).sort() } };
    });
  };

  // Build the UTC cron expression for the given draft (IST → UTC).
  const draftToUtcSchedule = (cur: { hours: number[]; dow: number[]; minute: string }): string | null => {
    const istMinute = parseInt(cur.minute, 10);
    if (!Number.isFinite(istMinute) || istMinute < 0 || istMinute > 59) return null;
    const utc = istToUtcCron(cur.hours, istMinute);
    return buildCron({
      minute: String(utc.minute),
      hour: hoursToCronField(utc.hours),
      dom: '*',
      month: '*',
      dow: dowToField(cur.dow),
    });
  };

  const save = async (job: Job) => {
    const cur = drafts[job.jobname];
    if (!cur) return;
    if (!cur.hours.length) {
      toast.error('Pick at least one hour');
      return;
    }
    const schedule = draftToUtcSchedule(cur);
    if (!schedule) {
      toast.error('Minute must be 0–59');
      return;
    }
    setSaving(job.jobname);
    const { error } = await supabase.rpc('admin_update_notification_job' as any, {
      p_jobname: job.jobname,
      p_schedule: schedule,
      p_active: cur.active,
    });
    setSaving(null);
    if (error) {
      toast.error(error.message);
    } else {
      toast.success(`${job.label} updated → ${schedule} UTC`);
      load();
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight flex items-center gap-2">
            <Bell className="h-5 w-5 text-primary" /> Notification Schedules
          </h1>
          <p className="text-sm text-muted-foreground">
            Control which hours each push notification runs. All times shown in <strong>IST</strong> (Asia/Kolkata).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          <span className="ml-2">Refresh</span>
        </Button>
      </div>

      {loading && jobs.length === 0 ? (
        <div className="grid place-items-center py-16 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : (
        Object.entries(grouped).map(([cat, list]) => (
          <div key={cat} className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{cat}</h2>
            {list.map((job) => {
              const cur = drafts[job.jobname];
              if (!cur) return null;
              return (
                <Card key={job.jobname}>
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <CardTitle className="text-base flex items-center gap-2">
                          {job.label}
                          {!cur.active && <Badge variant="outline" className="text-[10px]">Paused</Badge>}
                        </CardTitle>
                        <CardDescription className="text-xs">
                          {job.description || job.jobname}
                          <span className="ml-2 font-mono text-[10px] opacity-70">{job.schedule}</span>
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-foreground">Active</span>
                        <Switch
                          checked={cur.active}
                          onCheckedChange={(v) => setDrafts(d => ({ ...d, [job.jobname]: { ...cur, active: v } }))}
                        />
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <div className="mb-2 flex items-center gap-2 text-xs font-medium text-muted-foreground">
                        <Clock className="h-3 w-3" /> Hours (IST) — tap to toggle
                      </div>
                      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
                        {Array.from({ length: 24 }, (_, h) => {
                          const on = cur.hours.includes(h);
                          const istMin = parseInt(cur.minute, 10);
                          const minLabel = Number.isFinite(istMin) ? String(istMin).padStart(2, '0') : '00';
                          return (
                            <button
                              key={h}
                              onClick={() => toggleHour(job.jobname, h)}
                              className={`rounded-md border px-1 py-2 text-[11px] transition-colors ${
                                on
                                  ? 'border-primary bg-primary/15 text-primary font-semibold'
                                  : 'border-border text-muted-foreground hover:bg-foreground/5'
                              }`}
                              title={`IST ${String(h).padStart(2, '0')}:${minLabel}`}
                            >
                              <div>{String(h).padStart(2, '0')}</div>
                              <div className="text-[9px] opacity-70">:{minLabel}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end gap-4">
                      <div>
                        <div className="mb-1 text-xs font-medium text-muted-foreground">Days</div>
                        <div className="flex gap-1">
                          {DOW_LABELS.map((lbl, w) => {
                            const on = cur.dow.includes(w);
                            return (
                              <button
                                key={w}
                                onClick={() => toggleDow(job.jobname, w)}
                                className={`rounded-md border px-2 py-1 text-[11px] ${
                                  on ? 'border-primary bg-primary/15 text-primary font-semibold' : 'border-border text-muted-foreground hover:bg-foreground/5'
                                }`}
                              >{lbl}</button>
                            );
                          })}
                        </div>
                      </div>
                      <div>
                        <div className="mb-1 text-xs font-medium text-muted-foreground">Minute (IST)</div>
                        <Input
                          value={cur.minute}
                          onChange={(e) => setDrafts(d => ({ ...d, [job.jobname]: { ...cur, minute: e.target.value } }))}
                          className="h-9 w-24 font-mono text-xs"
                          placeholder="0"
                        />
                      </div>
                      <div className="ml-auto">
                        <Button onClick={() => save(job)} disabled={saving === job.jobname} size="sm">
                          {saving === job.jobname ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                          <span className="ml-2">Save</span>
                        </Button>
                      </div>
                    </div>

                    <div className="space-y-1 rounded-md border border-dashed border-border bg-muted/30 px-2 py-1.5 text-[11px]">
                      <div className="text-foreground">
                        <span className="text-muted-foreground">IST: </span>
                        runs at <span className="font-semibold">:{String(parseInt(cur.minute,10) || 0).padStart(2,'0')}</span> past hours{' '}
                        <span className="font-semibold">{compressHours(cur.hours)}</span>
                        {' '}({dowSummary(cur.dow)})
                      </div>
                      <div className="font-mono text-muted-foreground">
                        UTC cron: <span className="text-foreground/80">{draftToUtcSchedule(cur) ?? '— invalid minute —'}</span>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ))
      )}
    </div>
  );
}
