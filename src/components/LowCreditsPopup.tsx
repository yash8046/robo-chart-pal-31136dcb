import { Play, ShoppingCart, X, Wallet, AlertTriangle, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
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
  onWatchAd: () => void;
  credits: number | null;
  needed: number;
}

export default function LowCreditsPopup({ open, onClose, onWatchAd, credits, needed }: Props) {
  const navigate = useNavigate();

  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="max-h-[70dvh]">
        <DrawerHeader className="text-center pb-1">
          <div className="mx-auto w-12 h-12 rounded-full bg-warning/10 flex items-center justify-center mb-2">
            <AlertTriangle className="w-6 h-6 text-warning" />
          </div>
          <DrawerTitle className="text-sm">Not Enough Credits</DrawerTitle>
          <DrawerDescription className="text-[11px]">
            You have <span className="font-bold text-foreground">{credits ?? 0}</span> credit{(credits ?? 0) !== 1 ? 's' : ''} but need <span className="font-bold text-foreground">{needed}</span>
          </DrawerDescription>
        </DrawerHeader>

        <div className="px-4 pb-6 space-y-2.5">
          {/* Watch Ad Option */}
          <button
            onClick={onWatchAd}
            className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-gain/30 bg-gain/5 hover:bg-gain/10 active:scale-[0.98] transition-all"
            style={{ minHeight: 56 }}
          >
            <div className="p-2 rounded-lg bg-gain/20">
              <Play className="w-5 h-5 text-gain" />
            </div>
            <div className="flex-1 text-left">
              <div className="text-sm font-semibold text-foreground">Watch Ad</div>
              <div className="text-[10px] text-muted-foreground">Watch a short ad to earn 1 free credit</div>
            </div>
            <div className="text-sm font-bold text-gain">+1</div>
          </button>

          {/* Buy Credits Option */}
          <button
            onClick={() => { onClose(); navigate('/credits'); }}
            className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-primary/20 bg-primary/5 hover:bg-primary/10 active:scale-[0.98] transition-all"
            style={{ minHeight: 56 }}
          >
            <div className="p-2 rounded-lg bg-primary/10">
              <Wallet className="w-5 h-5 text-primary" />
            </div>
            <div className="flex-1 text-left">
              <div className="text-sm font-semibold text-foreground">Buy Credits</div>
              <div className="text-[10px] text-muted-foreground">Get top-up packs starting at ₹49</div>
            </div>
            <ShoppingCart className="w-4 h-4 text-muted-foreground" />
          </button>

          {/* Upgrade Option */}
          <button
            onClick={() => { onClose(); navigate('/pricing'); }}
            className="w-full flex items-center gap-3 p-3.5 rounded-xl border border-purple-500/20 bg-purple-500/5 hover:bg-purple-500/10 active:scale-[0.98] transition-all"
            style={{ minHeight: 56 }}
          >
            <div className="p-2 rounded-lg bg-purple-500/10">
              <Sparkles className="w-5 h-5 text-purple-400" />
            </div>
            <div className="flex-1 text-left">
              <div className="text-sm font-semibold text-foreground">Upgrade Plan</div>
              <div className="text-[10px] text-muted-foreground">Get daily credits & premium features</div>
            </div>
          </button>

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
