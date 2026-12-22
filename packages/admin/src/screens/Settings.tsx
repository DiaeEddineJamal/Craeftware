/* A settings group (site identity, header, footer…): one form, previewed on the site's home page. */
import { useParams } from 'react-router';
import { useSchema } from '@/api/schema';
import { useCrumbs } from '@/app/crumbs';
import { useI18n } from '@/i18n/i18n';
import { EditorSkeleton } from '@/editor/skeletons';
import { DocEditor } from './DocEditor';
import { NotFound } from './Soon';

export function SettingsEditor() {
  const { key = '' } = useParams();
  const { t, label } = useI18n();
  const { data: schema } = useSchema();
  const def = schema?.settings.find((s) => s.key === key);
  useCrumbs(def ? [{ label: t('nav_appearance') }, { label: label(def.label) }] : []);
  if (!schema) return <EditorSkeleton />;
  if (!def) return <NotFound />;
  return (
    <DocEditor
      key={key}
      title={label(def.label)}
      header={def.description ? <span className="block text-xs">{label(def.description)}</span> : null}
      sectioned={false}
      sections={[{ key: def.key, label: def.label, fields: def.fields }]}
      path={`/api/admin/settings/${key}`}
      history={{ kind: 'settings', ref: key }}
      preview={{ kind: 'settings', key }}
    />
  );
}
