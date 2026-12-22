/*
 * The client's identity (custom/brand.json, @frescokit/schema's brand.ts). The API writes it into the
 * page it serves, colours and font as CSS and the rest as data, so nothing shows in another look first.
 * In development Vite serves the page without it: it is asked for instead.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { pageLook, type Look } from './look';
import { useTheme } from '@frescokit/ui/theme/theme';

export function useBranding(): Look | undefined {
  const { setBrand } = useTheme();
  const { data } = useQuery({
    queryKey: ['brand'],
    queryFn: () => api<Look>('/api/auth/brand'),
    initialData: pageLook,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (!data) return;
    setBrand(data.primary);
    document.title = data.name;
    const root = document.documentElement.style;
    root.setProperty('--font-brand', data.font.family);
    root.setProperty('--radius', `${data.radius / 16}rem`);
  }, [data, setBrand]);
  return data;
}

/**
 * The client's logo, the one for the dark theme on dark surfaces, or the initial on the client's colour
 * when there is none or its file does not load. `size`: the menu's small mark, or the sign-in page's.
 */
export function BrandMark({ name, size, dark }: { name: string; size: 'sm' | 'lg'; dark?: boolean }) {
  const look = useBranding();
  const theme = useTheme();
  const [broken, setBroken] = useState('');
  const src = (dark ?? theme.dark) ? (look?.logoDark ?? look?.logo) : look?.logo;
  if (src && src !== broken)
    return (
      <img
        src={src}
        alt=""
        onError={() => setBroken(src)}
        className={size === 'sm' ? 'size-5 shrink-0 object-contain' : 'h-9 w-auto max-w-44 object-contain'}
      />
    );
  return (
    // no logo yet: the site's initial on its brand colour, not an empty tile (D95)
    <span
      aria-hidden
      className={
        size === 'sm'
          ? 'inline-flex size-5 shrink-0 items-center justify-center rounded-sm bg-primary text-[11px] font-medium text-primary-foreground'
          : 'inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-primary font-medium text-primary-foreground'
      }
    >
      {name.slice(0, 1)}
    </span>
  );
}
