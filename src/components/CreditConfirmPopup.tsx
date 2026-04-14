import { Brain, X, Wallet } from 'lucide-react';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from '@/components/ui/drawer';

interface Props {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  credits: number | null;
  cost: number;
  featureName: string;
}

export default function CreditConfirmPopup({ open, onClose, onConfirm, credits, cost, featureName }: Props) {
  const remaining = (credits ?? 0) - cost;

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="max-h-[60dvh]">
        <DrawerHeader className="text-center pb-1">
          <div className="mx-auto w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center mb-2">
            <Brain className="w-6 h-6 text-primary" />
          </div>
          <DrawerTitle className="text-sm">Get {featureName}?</DrawerTitle>
          <DrawerDescription className="text-[11px]">
            This will use <span className="font-bold text-foreground">{cost}</span> credit{cost !== 1 ? 's' : ''}.
            You have <span className="font-bold text-foreground">{credits ?? 0}</span> credit{(credits ?? 0) !== 1 ? 's' : ''}.
          </DrawerDescription>
        </DrawerHeader>

        <div className="px-4 pb-6 space-y-2.5">
          {/* Confirm */}
          <button
            onClick={onConfirm}
            className="w-full flex items-center justify-center gap-2 p-3.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 active:scale-[0.98] transition-all"
            style={{ minHeight: 52 }}
          >
            <Brain className="w-5 h-5" />
            Continue — Use {cost} Credit{cost !== 1 ? 's' : ''}
          </button>

          {/* Balance info */}
          <div className="flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground">
            <Wallet className="w-3 h-3" />
            <span>Remaining after: <span className="font-mono font-semibold text-foreground">{remaining}</span> credit{remaining !== 1 ? 's' : ''}</span>
          </div>

          {/* Cancel */}
          <button
            onClick={onClose}
            className="w-full py-2 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
          >
            Cancel
          </button>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
