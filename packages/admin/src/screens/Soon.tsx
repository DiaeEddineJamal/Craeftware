// TODO(frescokit): each route using this gets its screen in PLAN-phase-3 steps 7 to 18.
import { useCrumbs } from '@/app/crumbs';
import { useI18n } from '@/i18n/i18n';

export function Soon() {
  const { t } = useI18n();
  useCrumbs([]);
  return <p className="p-6 text-muted-foreground">{t('coming_soon')}</p>;
}

export function NotFound() {
  const { t } = useI18n();
  useCrumbs([]);
  return <p className="p-6 text-muted-foreground">{t('not_found')}</p>;
}
