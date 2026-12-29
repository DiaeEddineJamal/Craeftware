/*
 * Notifications: Rare UI's toast (D101). `toast()`, `toast.success()`, `toast.error()` work from anywhere;
 * the stack sits at the inline end corner (bottom left in Arabic), named for screen readers.
 */
import { useUiDir } from '@craeftware/ui/kit';
import { useMessages } from '@craeftware/ui/lib/i18n';
import { Toaster as RareToaster } from '@craeftware/ui/rare/toast';

export { toast } from '@craeftware/ui/rare/toast';

const messages = { dismiss: 'Dismiss notification', region: 'Notifications' };

export function Toaster() {
  const dir = useUiDir();
  const t = useMessages('animatedToastStack', messages);
  return (
    <RareToaster
      position={dir === 'rtl' ? 'bottom-left' : 'bottom-right'}
      dir={dir}
      containerAriaLabel={t('region')}
      dismissLabel={t('dismiss')}
    />
  );
}
