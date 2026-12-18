/*
 * A block's icon, named in the site definition (Phosphor names: "TextH", "Image"…). The icon set is
 * loaded on first use, in its own file, so only the page builder pays for it.
 */
import { Cube } from '@phosphor-icons/react';
import { useEffect, useState, type ComponentType } from 'react';

type IconSet = Record<string, ComponentType<{ className?: string; weight?: string }>>;
let set: IconSet | null = null;
let loading: Promise<IconSet> | null = null;
const load = () => (loading ??= import('@phosphor-icons/react').then((m) => (set = m as unknown as IconSet)));

export function BlockIcon({ name, className }: { name?: string; className?: string }) {
  const [icons, setIcons] = useState<IconSet | null>(set);
  useEffect(() => {
    if (!icons && name) void load().then(setIcons);
  }, [icons, name]);
  const Icon = (name && icons?.[name]) || Cube;
  return <Icon className={className} />;
}
