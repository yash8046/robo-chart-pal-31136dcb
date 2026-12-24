import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { preloadAdminChunks } from '@/App';
import { useTheme } from 'next-themes';
import {
  LayoutDashboard, Users, Flag, GitBranch, Brain, CreditCard, BarChart3, FlaskConical,
  Bell, Shield, Activity, Settings, Menu, X, Search, ArrowLeft, Sun, Moon, Megaphone,
  KeyRound, Clock, Cpu, PieChart, ArrowUpCircle, Trash2, ChevronRight,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAdminRole, type AppRole } from '@/hooks/useAdminRole';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import './admin.css';

// `require` mirrors role_permissions in the database and the routes in App.tsx;
// the database is what actually enforces access.
const NAV: Array<{ to: string; label: string; icon: LucideIcon; end?: boolean; require?: AppRole | AppRole[] }> = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/analytics', label: 'Analytics', icon: BarChart3, require: ['admin', 'analyst'] },
  { to: '/admin/statistics', label: 'Statistics', icon: PieChart, require: ['admin', 'analyst'] },
  { to: '/admin/users', label: 'Users', icon: Users, require: ['admin', 'moderator', 'support'] },
  { to: '/admin/flags', label: 'Feature flags', icon: Flag, require: 'admin' },
  { to: '/admin/fno', label: 'F&O controls', icon: GitBranch, require: 'admin' },
  { to: '/admin/ai', label: 'AI usage', icon: Brain, require: ['admin', 'analyst'] },
  { to: '/admin/ai-models', label: 'AI models', icon: Cpu, require: 'super_admin' },
  { to: '/admin/credits', label: 'Credits', icon: CreditCard, require: 'admin' },
  { to: '/admin/pricing', label: 'Regional prices', icon: CreditCard, require: 'admin' },
  { to: '/admin/ads', label: 'Ads', icon: Megaphone, require: 'admin' },
  { to: '/admin/promos', label: 'Promos', icon: Megaphone, require: 'admin' },
  { to: '/admin/revenue', label: 'Revenue', icon: BarChart3, require: ['admin', 'analyst'] },
  { to: '/admin/experiments', label: 'Experiments', icon: FlaskConical, require: 'admin' },
  { to: '/admin/notifications', label: 'Broadcasts', icon: Bell, require: ['admin', 'support'] },
  { to: '/admin/notification-schedules', label: 'Notification schedules', icon: Clock, require: 'super_admin' },
  { to: '/admin/security', label: 'Security', icon: Shield, require: ['admin', 'moderator', 'support'] },
  { to: '/admin/deletions', label: 'Account deletions', icon: Trash2, require: ['admin', 'moderator', 'support'] },
  { to: '/admin/health', label: 'System health', icon: Activity, require: 'admin' },
  { to: '/admin/api-keys', label: 'API keys', icon: KeyRound, require: 'super_admin' },
  { to: '/admin/updates', label: 'App updates', icon: ArrowUpCircle, require: 'admin' },
  { to: '/admin/diagnostics', label: 'Order diagnostics', icon: Settings, require: 'admin' },
];
const GROUPS = [
  { label: 'Overview', paths: ['/admin', '/admin/analytics', '/admin/statistics', '/admin/users'] },
  { label: 'Product', paths: ['/admin/flags', '/admin/fno', '/admin/ai', '/admin/ai-models', '/admin/experiments', '/admin/updates'] },
  { label: 'Revenue', paths: ['/admin/revenue', '/admin/credits', '/admin/pricing', '/admin/ads', '/admin/promos'] },
  { label: 'Operations', paths: ['/admin/notifications', '/admin/notification-schedules', '/admin/security', '/admin/deletions', '/admin/health', '/admin/api-keys', '/admin/diagnostics'] },
];

export default function AdminLayout() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { roles, has } = useAdminRole();
  const visibleNav = NAV.filter(item => (!item.require || has(item.require)) && item.label.toLowerCase().includes(search.trim().toLowerCase()));
  const location = useLocation();
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';
  const currentPage = NAV.find(item => item.to === location.pathname)?.label ?? 'Users';

  useEffect(() => { preloadAdminChunks(); }, []);
  useEffect(() => { setOpen(false); }, [location.pathname]);
  // The menu is longer than the screen: keep the current page's entry visible, also once the
  // staff roles have loaded and the full menu appears.
  useEffect(() => {
    document.querySelector('.admin-nav-link[aria-current="page"]')?.scrollIntoView({ block: 'nearest' });
  }, [location.pathname, roles.length]);
  useEffect(() => {
    const root = document.querySelector('.admin-shell');
    if (!root) return;
    // Mobile rows retain the actual column names, even on older pages
    // that do not explicitly provide labels. Observe asynchronously loaded rows.
    const labelTables = () => {
      root.querySelectorAll('table').forEach(table => {
        const headings = Array.from(table.querySelectorAll('thead tr:last-child th')).map(cell => cell.textContent?.trim() || 'Actions');
        if (!headings.length) return;
        table.querySelectorAll('tbody tr').forEach(row => {
          Array.from(row.children).forEach((cell, index) => {
            if (cell.tagName !== 'TD' || cell.hasAttribute('colspan') || cell.hasAttribute('data-label')) return;
            cell.setAttribute('data-label', headings[index] ?? '');
          });
        });
      });
    };
    labelTables();
    const observer = new MutationObserver(labelTables);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [location.pathname]);
  useEffect(() => {
    document.body.setAttribute('data-admin-active', '');
    return () => { document.body.removeAttribute('data-admin-active'); };
  }, []);

  const sidebar = <>
    <div className="flex min-h-20 shrink-0 items-center justify-between gap-2 border-b border-border/50 px-5 pt-[env(safe-area-inset-top)]">
      <Link to="/admin" className="flex min-h-11 items-center gap-3" aria-label="Algo Insight admin dashboard">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-primary/20 bg-primary/10 text-primary"><Shield className="h-4 w-4" /></div>
        <div><div className="text-sm font-semibold">Algo Insight</div><div className="mt-0.5 text-[11px] text-muted-foreground">Admin workspace</div></div>
      </Link>
      <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close menu" className="h-11 w-11 shrink-0 md:hidden"><X /></Button>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-4">
      <div className="relative mb-5 px-1">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a page" aria-label="Find an admin page" className="h-11 border-border/50 bg-background/40 pl-10 text-xs" />
      </div>
      <nav aria-label="Admin navigation" className="space-y-5">
        {GROUPS.map(group => {
          const items = visibleNav.filter(item => group.paths.includes(item.to));
          if (!items.length) return null;
          return <div key={group.label}>
            <div className="mb-1.5 px-3 text-[10px] font-medium uppercase text-muted-foreground">{group.label}</div>
            <div className="space-y-1">{items.map(({ to, label, icon: Icon, end }) => <NavLink key={to} to={to} end={end} onClick={() => { setOpen(false); setSearch(''); }}
              className={({ isActive }) => cn('admin-nav-link flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition-colors', isActive ? 'text-primary' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground')}>
              <Icon className="h-4 w-4 shrink-0" /><span className="min-w-0 flex-1">{label}</span>
            </NavLink>)}</div>
          </div>;
        })}
        {!visibleNav.length && <p className="px-3 py-6 text-center text-xs text-muted-foreground">No pages found</p>}
      </nav>
    </div>
    <div className="shrink-0 space-y-3 border-t border-border/50 px-4 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
      <div className="flex flex-wrap gap-1.5">{roles.map(role => <Badge key={role} variant="outline" className="border-border/60 text-[10px] font-normal text-muted-foreground">{role.replace('_', ' ')}</Badge>)}</div>
      <Button asChild variant="ghost" className="w-full justify-start text-xs text-muted-foreground"><Link to="/"><ArrowLeft />Back to app</Link></Button>
    </div>
  </>;

  return <div className="admin-workspace fixed inset-0 flex overflow-hidden bg-background text-foreground">
    <aside className="admin-chrome hidden w-64 shrink-0 flex-col border-r md:flex">{sidebar}</aside>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="admin-chrome z-10 flex min-h-16 shrink-0 items-center justify-between gap-3 border-b px-4 pt-[env(safe-area-inset-top)] md:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <Button variant="ghost" size="icon" aria-label="Open menu" className="h-11 w-11 shrink-0 md:hidden" onClick={() => setOpen(true)}><Menu /></Button>
          <div className="hidden items-center gap-2 text-xs text-muted-foreground md:flex"><Shield className="h-3.5 w-3.5" /><span>Workspace</span><ChevronRight className="h-3.5 w-3.5" /></div>
          <span className="truncate text-sm font-medium">{currentPage}</span>
        </div>
        <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0 text-muted-foreground" onClick={() => setTheme(isDark ? 'light' : 'dark')} aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'} title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}>{isDark ? <Sun /> : <Moon />}</Button>
      </header>
      <main aria-label="Admin page" className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <div className="admin-shell mx-auto w-full max-w-7xl px-5 py-6 md:px-8 md:py-8" key={location.pathname}><Outlet /></div>
      </main>
    </div>
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="left" className="admin-drawer w-[88vw] max-w-80 border-border/50" aria-describedby="admin-menu-description">
        <SheetTitle className="sr-only">Admin navigation</SheetTitle>
        <SheetDescription id="admin-menu-description" className="sr-only">Choose an admin page</SheetDescription>
        {sidebar}
      </SheetContent>
    </Sheet>
  </div>;
}
