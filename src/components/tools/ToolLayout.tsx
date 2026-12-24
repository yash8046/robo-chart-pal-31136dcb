import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import { Button } from '@/components/ui/button';
import './tools.css';

export default function ToolLayout({ title, showTitleHeader = true, children }: { title: string; showTitleHeader?: boolean; children: ReactNode }) {
  return <DesktopLayout><div className="flex h-[100dvh] min-w-0 flex-col overflow-hidden"><TopBar />
    <main className="tools-workspace flex-1 overflow-y-auto overscroll-contain px-3 pb-[calc(var(--app-safe-area-inset-bottom)+100px)] pt-2 md:px-6 md:pb-8">
      <div className="mx-auto max-w-6xl space-y-4">
        {!showTitleHeader && <h1 className="sr-only">{title}</h1>}
        {showTitleHeader && <header className="flex items-center gap-2 border-b border-border pb-2">{title !== 'Tools' && <Button variant="ghost" size="icon" className="min-h-11 min-w-11" asChild><Link to="/tools" aria-label="Tools"><ArrowLeft className="h-5 w-5" /></Link></Button>}<h1 className="text-xl font-semibold">{title}</h1></header>}
        {children}
      </div>
    </main></div></DesktopLayout>;
}