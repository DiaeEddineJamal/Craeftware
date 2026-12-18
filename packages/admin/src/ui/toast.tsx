/*
 * Notifications: beUI's toast stack. `toast()`, `toast.success()` and `toast.error()` work from
 * anywhere; the stack sits at the inline end corner (bottom left in Arabic), with Phosphor icons.
 */
import { CheckCircle, Info, Spinner, Warning, XCircle } from '@phosphor-icons/react';
import { useI18n } from '@/i18n/i18n';
import { Toaster as BeToaster } from '@/ui/motion/animated-toast-stack';

export { toast } from '@/ui/motion/animated-toast-stack';

const icons = {
  success: <CheckCircle className="size-4 text-success" weight="fill" />,
  info: <Info className="size-4" />,
  warning: <Warning className="size-4 text-warning" weight="fill" />,
  error: <XCircle className="size-4 text-destructive" weight="fill" />,
  loading: <Spinner className="size-4 animate-spin" />,
};

export function Toaster() {
  const { dir } = useI18n();
  return <BeToaster position={dir === 'rtl' ? 'bottom-left' : 'bottom-right'} icons={icons} closeButton />;
}
