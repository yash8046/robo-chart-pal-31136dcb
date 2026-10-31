import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { preloadAdminChunks } from '@/App';
import { useTheme } from 'next-themes';
import {
  LayoutDashboard, Users, Flag, GitBranch, Brain, CreditCard, BarChart3, FlaskConical,
  Bell, Shield, Activity, Settings, Menu, X, Search, ArrowLeft, LogOut, Sun, Moon, Megaphone, KeyRound, Clock, Cpu, PieChart, ArrowUpCircle, Trash2,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAdminRole, type AppRole } from '@/hooks/useAdminRole';
import { Badge } from '@/components/ui/badge';

const NAV: Array<{ to: string; label: string; icon: any; end?: boolean; require?: AppRole | AppRole[] }> = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/analytics', label: 'Product Analytics', icon: BarChart3, require: ['admin', 'analyst'] },
  { to: '/admin/statistics', label: 'Statistics', icon: PieChart, require: ['admin', 'analyst'] },
  { to: '/admin/users', label: 'Users', icon: Users, require: ['admin', 'moderator', 'support'] },
  
  { to: '/admin/flags', label: 'Feature Flags', icon: Flag, require: 'admin' },
  { to: '/admin/fno', label: 'F&O Controls', icon: GitBranch, require: 'admin' },
  { to: '/admin/ai', label: 'AI Control', icon: Brain, require: ['admin', 'analyst'] },
  { to: '/admin/ai-models', label: 'AI Models', icon: Cpu, require: 'super_admin' },
  { to: '/admin/credits', label: 'Credits', icon: CreditCard, require: 'admin' },
  { to: '/admin/pricing', label: 'Regional Pricing', icon: CreditCard, require: 'admin' },
  { to: '/admin/ads', label: 'Ad Monetization', icon: Megaphone, require: 'admin' },
  { to: '/admin/promos', label: 'Promo Popups', icon: Megaphone, require: 'admin' },
  { to: '/admin/revenue', label: 'Revenue', icon: BarChart3, require: ['admin', 'analyst'] },
  { to: '/admin/experiments', label: 'Experiments', icon: FlaskConical, require: ['admin', 'analyst'] },
  { to: '/admin/notifications', label: 'Broadcasts', icon: Bell, require: ['admin', 'moderator'] },
  { to: '/admin/notification-schedules', label: 'Notification Schedules', icon: Clock, require: 'super_admin' },
  { to: '/admin/security', label: 'Security & Audit', icon: Shield, require: ['admin', 'moderator'] },
  { to: '/admin/deletions', label: 'Account Deletions', icon: Trash2, require: ['admin', 'moderator', 'support'] },
  { to: '/admin/health', label: 'System Health', icon: Activity, require: ['admin', 'analyst'] },
  { to: '/admin/api-keys', label: 'API Keys', icon: KeyRound, require: 'super_admin' },
  { to: '/admin/updates', label: 'App Updates', icon: ArrowUpCircle, require: 'admin' },
  { to: '/admin/diagnostics', label: 'Order Diagnostics', icon: Settings, require: ['admin', 'support'] },
];

export default function AdminLayout() {
  const [open, setOpen] = useState(false);
  const { roles, has } = useAdminRole();
  const visibleNav = NAV.filter((item) => !item.require || has(item.require));
  const location = useLocation();
  const { resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === 'dark';

  useEffect(() => { preloadAdminChunks(); }, []);
  useEffect(() => { setOpen(false); }, [location.pathname]);

  // Escape closes drawer. Body scroll lock is NOT needed because `<main>` is
  // the only scroller — document/body never scroll inside the admin shell.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const SidebarInner = (
    <>
      <div
        className="flex shrink-0 items-center justify-between border-b border-border px-4"
        style={{ paddingTop: 'env(safe-area-inset-top)', height: 'calc(3.5rem + env(safe-area-inset-top))' }}
      >
        <Link to="/admin" className="flex items-center gap-2">
          <div className="grid h-7 w-7 place-items-center rounded-md bg-gradient-to-br from-primary to-primary/40 text-xs font-bold text-primary-foreground">A</div>
          <span className="text-sm font-semibold tracking-tight">Algo Admin</span>
        </Link>
        <div className="flex items-center gap-1">
          <button onClick={() => setTheme(isDark ? 'light' : 'dark')} className="hidden h-9 w-9 place-items-center rounded-md hover:bg-foreground/5 md:grid" aria-label="Toggle theme">{isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
          <button onClick={() => setOpen(false)} aria-label="Close menu" className="grid h-9 w-9 place-items-center rounded-md hover:bg-foreground/5 md:hidden"><X className="h-4 w-4" /></button>
        </div>
      </div>

      <div
        className="flex-1 overflow-y-auto overscroll-contain"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <div className="px-3 py-3">
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <Search className="h-3.5 w-3.5" /> <span>Search…</span>
            <kbd className="ml-auto rounded bg-muted px-1.5 py-0.5 text-[10px]">⌘K</kbd>
          </div>
        </div>

        <nav className="space-y-0.5 px-2 pb-4">
          {visibleNav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end as any}
              onClick={() => setOpen(false)}
              className={({ isActive }) => cn(
                'flex min-h-[44px] items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                isActive ? 'bg-primary/15 text-primary' : 'text-muted-foreground hover:bg-foreground/5 hover:text-foreground',
              )}
            >
              <Icon className="h-4 w-4 shrink-0" /> <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      <div
        className="shrink-0 border-t border-border p-3"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-center gap-2 rounded-md bg-muted/40 px-3 py-2 text-xs">
          <div className="grid h-7 w-7 place-items-center rounded-full bg-primary/20 text-[10px] font-semibold text-primary">SA</div>
          <div className="flex-1 truncate">
            <div className="truncate text-foreground">Admin</div>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {roles.slice(0, 2).map((r) => (
                <Badge key={r} variant="outline" className="h-4 px-1 py-0 text-[9px] uppercase tracking-wide">{r.replace('_', ' ')}</Badge>
              ))}
            </div>
          </div>
          <Link to="/" className="grid h-7 w-7 place-items-center rounded text-muted-foreground hover:bg-foreground/5 hover:text-foreground"><LogOut className="h-3.5 w-3.5" /></Link>
        </div>
      </div>
    </>
  );

  return (
    // Root: viewport-sized flex column, NEVER scrolls. Scrolling lives inside <main>.
    <div className="fixed inset-0 flex flex-col bg-background text-foreground overflow-hidden">
      {/* Mobile top bar */}
      <header
        className="flex shrink-0 items-center justify-between border-b border-border bg-background px-3 md:hidden"
        style={{ paddingTop: 'env(safe-area-inset-top)', height: 'calc(3.5rem + env(safe-area-inset-top))' }}
      >
        <div className="flex items-center gap-2">
          <button onClick={() => setOpen(true)} aria-label="Open menu" className="grid h-10 w-10 place-items-center rounded-md hover:bg-foreground/5"><Menu className="h-5 w-5" /></button>
          <Link to="/admin" className="font-semibold tracking-tight">Algo Admin</Link>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => setTheme(isDark ? 'light' : 'dark')} className="grid h-10 w-10 place-items-center rounded-md hover:bg-foreground/5">{isDark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>
          <Link to="/" className="grid h-10 w-10 place-items-center rounded-md hover:bg-foreground/5"><ArrowLeft className="h-5 w-5" /></Link>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Desktop sidebar — inline, static column, no transforms */}
        <aside className="hidden md:flex md:w-64 md:shrink-0 md:flex-col md:border-r md:border-border md:bg-background">
          {SidebarInner}
        </aside>

        {/* Main scroller — the ONLY scroll container in the admin shell */}
        <main
          className="relative flex-1 min-w-0 overflow-y-auto overflow-x-hidden overscroll-contain"
          style={{ WebkitOverflowScrolling: 'touch' }}
        >
          <div className="admin-shell mx-auto w-full max-w-7xl px-4 py-4 md:px-6 md:py-6" key={location.pathname}>
            <Outlet />
          </div>
        </main>
      </div>

      {/* Mobile drawer + overlay — rendered via portal at <body> root so no
          transformed/blurred/scrolling ancestor can break fixed positioning
          or composite layering in Android WebView. */}
      {createPortal(
        <>
          <div
            onClick={() => setOpen(false)}
            className={cn(
              'fixed inset-0 z-[100] bg-black/60 md:hidden transition-opacity duration-200',
              open ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none',
            )}
            style={{ touchAction: 'none', overscrollBehavior: 'contain' }}
            aria-hidden={!open}
          />
          <aside
            className={cn(
              'fixed inset-y-0 left-0 z-[101] flex w-[82%] max-w-[20rem] flex-col border-r border-border bg-background shadow-2xl md:hidden',
              'transition-transform duration-200 ease-out will-change-transform',
              open ? 'translate-x-0' : '-translate-x-full',
            )}
            style={{ height: '100dvh', overscrollBehavior: 'contain', touchAction: 'pan-y' }}
            aria-hidden={!open}
          >
            {SidebarInner}
          </aside>
        </>,
        document.body,
      )}
    </div>
  );
}
