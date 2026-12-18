import { useCrumbs } from '@/app/crumbs';
import { useI18n } from '@/i18n/i18n';

export function NotFound() {
  const { t } = useI18n();
  useCrumbs([]);
  return <p className="p-6 text-muted-foreground">{t('not_found')}</p>;
}
