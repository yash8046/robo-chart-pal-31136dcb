import { Card } from '@/components/ui/card';
import { Construction } from 'lucide-react';

export default function AdminPlaceholderPage({ title, description }: { title: string; description?: string }) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      <Card className="flex flex-col items-center justify-center gap-3 border-dashed border-white/10 bg-white/[0.02] p-12 text-center">
        <Construction className="h-8 w-8 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">Coming in next iteration.</p>
      </Card>
    </div>
  );
}
