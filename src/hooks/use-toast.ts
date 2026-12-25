import type { ReactNode } from 'react';
import { toast as sonner } from 'sonner';

interface ToastInput {
  title?: ReactNode;
  description?: ReactNode;
  variant?: 'default' | 'destructive';
  duration?: number;
}

/**
 * The older toast call, shown by the same toaster as every other message. Two systems
 * used to put messages in two places with two looks. New code imports `sonner` directly.
 */
export function toast({ title, description, variant, duration }: ToastInput) {
  const show = variant === 'destructive' ? sonner.error : sonner;
  const id = show(title ?? description, { description: title ? description : undefined, duration });
  return { id: String(id), dismiss: () => { sonner.dismiss(id); } };
}

export function useToast() {
  return { toast, dismiss: (id?: string) => { sonner.dismiss(id); } };
}
