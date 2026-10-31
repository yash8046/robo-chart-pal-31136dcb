import { type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import DesktopLayout from '@/components/DesktopLayout';
import TopBar from '@/components/TopBar';
import { Button } from '@/components/ui/button';

export default function ToolLayout({ title, children }: { title: string; children: ReactNode }) {
  return <DesktopLayout><div className="flex h-[100dvh] min-w-0 flex-col overflow-hidden"><TopBar />
    <main className="flex-1 overflow-y-auto px-4 pb-28 pt-5 md:px-8 md:pb-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <header className="flex items-center gap-3"><Button variant="ghost" size="icon" asChild><Link to="/tools" aria-label="Tools"><ArrowLeft className="h-5 w-5" /></Link></Button><h1 className="text-2xl font-semibold">{title}</h1></header>
        {children}
      </div>
    </main></div></DesktopLayout>;
}