import { useI18n } from '@/i18n/i18n';
import { useTheme } from '@/theme/theme';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { CheckCircleIcon, InfoIcon, WarningIcon, XCircleIcon, SpinnerIcon } from '@phosphor-icons/react';

const Toaster = ({ ...props }: ToasterProps) => {
  const { dark } = useTheme();
  const { dir } = useI18n();

  return (
    <Sonner
      theme={dark ? 'dark' : 'light'}
      dir={dir}
      // the inline end corner: bottom right, bottom left in Arabic
      position={dir === 'rtl' ? 'bottom-left' : 'bottom-right'}
      className="toaster group"
      icons={{
        success: <CheckCircleIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <WarningIcon className="size-4" />,
        error: <XCircleIcon className="size-4" />,
        loading: <SpinnerIcon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: 'cn-toast',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
