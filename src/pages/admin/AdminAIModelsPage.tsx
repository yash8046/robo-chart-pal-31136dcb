import { AdminPageHeader } from '@/components/admin/AdminPage';
import { Card } from '@/components/ui/card';
import { AI_MODEL_CHOICES, AI_MODEL_SLOTS, fixedAiModelForSetting } from '../../../supabase/functions/_shared/ai/modelPolicy';

// Read-only on purpose: the server takes the model from modelPolicy.ts and
// ignores anything saved in the database, so a picker here changed nothing.
export default function AdminAIModelsPage() {
  return (
    <div className="space-y-4">
      <AdminPageHeader title="AI models" description="Which model each AI feature uses. The choice is part of the server code, so changing it needs a deploy." />
      <Card className="border-border/50 bg-muted/30">
        <ul className="divide-y divide-border/50">
          {AI_MODEL_SLOTS.map((slot) => {
            const model = fixedAiModelForSetting(slot.key);
            return (
              <li key={slot.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
                <div className="min-w-0"><h2 className="!text-sm font-medium">{slot.title}</h2><p className="text-xs text-muted-foreground">{slot.description}</p></div>
                <span className="text-sm">{AI_MODEL_CHOICES.find((c) => c.value === model)?.label ?? model}</span>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
