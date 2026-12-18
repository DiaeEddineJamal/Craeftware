/*
 * The one loader (BRIEF §4.5): thinking-orbs, 20 px. It draws a still frame under
 * prefers-reduced-motion. Shown only after a short wait, so quick loads never flash it.
 */
import { useEffect, useState } from 'react';
import { ThinkingOrb } from 'thinking-orbs';
import { useMessages } from '@frescokit/ui/lib/i18n';
import { cn } from '@frescokit/ui/lib/utils';
import { useTheme } from '@frescokit/ui/theme/theme';

const messages = { loading: 'Loading…' };

export function Loader({ fullscreen = false, className }: { fullscreen?: boolean; className?: string }) {
  const t = useMessages('loader', messages);
  const { dark } = useTheme();
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), 200);
    return () => clearTimeout(id);
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn('flex items-center justify-center', fullscreen && 'min-h-svh', className)}
    >
      {shown ? (
        <ThinkingOrb state="working" size={20} theme={dark ? 'dark' : 'light'} aria-label={t('loading')} />
      ) : null}
      <span className="sr-only">{t('loading')}</span>
    </div>
  );
}
