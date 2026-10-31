import { type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import { Button } from '@/components/ui/button';

export default function ToolLayout({ title, children }: { title: string; children: ReactNode }) {
  const isHub = useLocation().pathname === '/tools';
  return <DesktopLayout><div className="flex h-[100dvh] min-w-0 flex-col overflow-hidden"><TopBar />
    <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(12rem+env(safe-area-inset-bottom,0px))] pt-5 md:px-8 md:pb-8 md:pt-8">
      <div className="mx-auto max-w-6xl space-y-5 md:space-y-6">
        <header className="flex min-h-11 items-center gap-3">{!isHub && <Button variant="outline" size="icon" className="glass-surface h-11 w-11 shrink-0 rounded-lg" asChild><Link to="/tools" aria-label="Back to Tools"><ArrowLeft className="h-5 w-5" /></Link></Button>}<h1 className="min-w-0 break-words text-2xl font-semibold">{title}</h1></header>
        {children}
      </div>
    </main></div></DesktopLayout>;
}