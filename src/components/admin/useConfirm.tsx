import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Adds a text box; its value is the answer. */
  input?: { label: string; placeholder?: string; maxLength?: number };
  /** The confirm button stays off until exactly this is typed. */
  typeToConfirm?: string;
};

/**
 * `await confirm({...})` gives the typed text ('' without a text box) when the
 * admin confirms and null when they cancel. Render `dialog` once in the page.
 */
export function useConfirm() {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const answer = useRef<((value: string | null) => void) | null>(null);

  const confirm = useCallback((next: ConfirmOptions) => {
    answer.current?.(null);
    setText('');
    setOptions(next);
    setOpen(true);
    return new Promise<string | null>((resolve) => { answer.current = resolve; });
  }, []);
  const finish = (value: string | null) => {
    setOpen(false);
    answer.current?.(value);
    answer.current = null;
  };

  const needsText = options?.input || options?.typeToConfirm;
  const dialog = (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) finish(null); }}>
      {options && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{options.title}</AlertDialogTitle>
            <AlertDialogDescription>{options.description}</AlertDialogDescription>
          </AlertDialogHeader>
          {needsText && (
            <div className="space-y-2">
              <Label htmlFor="admin-confirm-text">{options.typeToConfirm ? <>Type <strong>{options.typeToConfirm}</strong> to confirm</> : options.input!.label}</Label>
              <Textarea id="admin-confirm-text" value={text} onChange={(e) => setText(e.target.value)} rows={options.typeToConfirm ? 1 : 3}
                placeholder={options.input?.placeholder} maxLength={options.input?.maxLength ?? 500} autoComplete="off" />
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={!!options.typeToConfirm && text.trim() !== options.typeToConfirm}
              className={options.destructive ? 'bg-destructive text-destructive-foreground hover:bg-destructive/90' : undefined}
              onClick={(e) => { e.preventDefault(); finish(text.trim()); }}
            >
              {options.confirmLabel}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
  return { confirm, dialog };
}
