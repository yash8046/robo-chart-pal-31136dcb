import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { clock, describeSchedule, isNextDay, parseSchedule, toCron } from '@/components/admin/cronSchedule';
import { useAdminList } from '@/components/admin/useAdminList';
import { useConfirm } from '@/components/admin/useConfirm';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { toast } from '@/hooks/use-toast';
import { adminRpc, errorMessage } from '@/lib/adminRequests';
import { cn } from '@/lib/utils';

type Job = { jobname: string; schedule: string; active: boolean; label: string; description: string | null };
type Confirm = ReturnType<typeof useConfirm>['confirm'];
const DAYS: [day: number, label: string][] = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];

export default function AdminNotificationsPage() {
  const { data, loading, error, load } = useAdminList<Job[]>('admin_list_notification_jobs');
  const { confirm, dialog } = useConfirm();
  return (
    <div className="space-y-4">
      <AdminPageHeader title="Notification schedules" description="When each automatic notification is sent. All times are Indian time.">
        <RefreshButton onClick={load} loading={loading} />
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />
      {!data?.length ? !error && <Card className="border-border/50 bg-muted/30 p-10 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : 'No scheduled notifications.'}</Card>
        : <Card className="divide-y divide-border/50 border-border/50 bg-muted/30">{data.map((job) => <JobRow key={`${job.jobname} ${job.schedule}`} job={job} confirm={confirm} onChanged={load} />)}</Card>}
      {dialog}
    </div>
  );
}

function JobRow({ job, confirm, onChanged }: { job: Job; confirm: Confirm; onChanged: () => void }) {
  const saved = useMemo(() => parseSchedule(job.schedule), [job.schedule]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hours, setHours] = useState(saved?.hours ?? []);
  const [days, setDays] = useState(saved?.days ?? []);
  const [minute, setMinute] = useState(String(saved?.minute ?? 0));

  const at = Number(minute);
  const problem = !/^\d{1,2}$/.test(minute) || at > 59 ? 'The minute must be from 0 to 59.' : !hours.length ? 'Pick at least one hour.' : !days.length ? 'Pick at least one day.' : null;
  const next = problem ? null : toCron({ minute: at, hours, days });
  // Compared in one notation: the server may hold "1-5" where this screen writes "1,2,3,4,5".
  const changed = !!next && !!saved && next !== toCron(saved);
  const toggle = (list: number[], value: number) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const save = async (patch: { p_schedule?: string; p_active?: boolean }, done: string) => {
    setSaving(true);
    try { await adminRpc('admin_update_notification_job', { p_jobname: job.jobname, p_schedule: patch.p_schedule ?? null, p_active: patch.p_active ?? null }); toast({ title: done, description: job.label }); onChanged(); }
    catch (e) { toast({ title: 'Not saved', description: errorMessage(e), variant: 'destructive' }); }
    setSaving(false);
  };
  const setActive = async (on: boolean) => {
    if (!on && await confirm({ title: `Stop ${job.label}?`, description: 'It will not run again until you turn it back on.', confirmLabel: 'Stop it', destructive: true }) === null) return;
    void save({ p_active: on }, on ? 'Turned on' : 'Stopped');
  };

  // Hours in the order they happen: the cron day starts at 05:30 in India.
  const order = Array.from({ length: 24 }, (_, i) => i).sort((a, b) => Number(isNextDay(a, at || 0)) - Number(isNextDay(b, at || 0)) || a - b);
  const late = hours.some((h) => isNextDay(h, at || 0)) && days.length < 7;
  const chip = (on: boolean) => cn('min-h-9 rounded-md border px-2 text-xs tabular-nums', on ? 'border-primary bg-primary/15 font-semibold text-primary' : 'border-border text-muted-foreground hover:bg-muted/40');

  return (
    <div className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold">{job.label}</h2>
          {job.description && <p className="text-xs text-muted-foreground">{job.description}</p>}
          <p className={cn('mt-1 text-sm', !job.active && 'text-muted-foreground line-through')}>{describeSchedule(job.schedule)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {saved && <Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close' : 'Change'}</Button>}
          <Switch checked={job.active} disabled={saving} onCheckedChange={setActive} aria-label={`${job.label} on`} />
        </div>
      </div>
      {open && saved && (
        <div className="mt-4 space-y-4">
          <fieldset><legend className="mb-2 text-xs text-muted-foreground">Days it starts</legend>
            <div className="flex flex-wrap gap-1.5">{DAYS.map(([d, label]) => <button key={d} type="button" aria-pressed={days.includes(d)} onClick={() => setDays(toggle(days, d))} className={chip(days.includes(d))}>{label}</button>)}</div>
          </fieldset>
          <fieldset><legend className="mb-2 text-xs text-muted-foreground">Hours</legend>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">{order.map((h) => <button key={h} type="button" aria-pressed={hours.includes(h)} onClick={() => setHours(toggle(hours, h))} className={chip(hours.includes(h))}>{clock(h * 60 + (problem && !hours.length ? 0 : at || 0))}</button>)}</div>
          </fieldset>
          {late && <p className="text-xs text-muted-foreground">Times before 05:30 are sent the night after the chosen day.</p>}
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1.5"><Label htmlFor={`${job.jobname}-minute`}>Minute</Label><Input id={`${job.jobname}-minute`} type="number" inputMode="numeric" min={0} max={59} value={minute} onChange={(e) => setMinute(e.target.value)} className="w-20" /></div>
            <Button disabled={!changed || saving} onClick={() => save({ p_schedule: next! }, 'New schedule saved')}>{saving && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
            <p role="status" className={cn('pb-2 text-xs', problem ? 'text-warning' : 'text-muted-foreground')}>{problem ?? (changed ? describeSchedule(next!) : '')}</p>
          </div>
        </div>
      )}
    </div>
  );
}
