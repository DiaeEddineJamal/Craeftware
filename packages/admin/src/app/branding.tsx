/*
 * The client's identity (custom/brand.json, @craeftware/schema's brand.ts). The API writes it into the
 * page it serves, colours and font as CSS and the rest as data, so nothing shows in another look first.
 * In development Vite serves the page without it: it is asked for instead.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from '@/api/client';
import { pageLook, type Look } from './look';
import { useTheme } from '@craeftware/ui/theme/theme';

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
 * when there is none or its file does not load. `size`: the menu's small mark, or the sign-in page's, which
 * says the name too.
 */
export function BrandMark({ name, size, dark }: { name: string; size: 'sm' | 'lg'; dark?: boolean }) {
  const look = useBranding();
  const theme = useTheme();
  const [broken, setBroken] = useState('');
  const logo = (dark ?? theme.dark) ? (look?.logoDark ?? look?.logo) : look?.logo;
  // the menu's mark is a small square: the icon when there is one, and never a wide logo shrunk to a line
  const src = size === 'sm' ? (look?.favicon ?? logo) : logo;
  if (src && src !== broken)
    return (
      <img
        src={src}
        // the menu writes the name beside its mark; on the sign-in page the logo is the name
        alt={size === 'sm' ? '' : name}
        onError={() => setBroken(src)}
        onLoad={(e) => {
          const { naturalWidth: w, naturalHeight: h } = e.currentTarget;
          if (size === 'sm' && w > h * 1.6) setBroken(src);
        }}
        className={
          size === 'sm'
            ? 'size-5 shrink-0 object-contain'
            : 'h-9 w-auto min-w-0 max-w-44 object-contain object-left rtl:object-right'
        }
      />
    );
  // no logo yet, or one that doesn't load: the site's initial on its brand colour, not an empty tile (D95)
  if (size === 'sm')
    return (
      <span
        aria-hidden
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm bg-primary text-[11px] font-medium text-primary-foreground"
      >
        {name.slice(0, 1)}
      </span>
    );
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <span
        aria-hidden
        className="inline-flex size-9 shrink-0 items-center justify-center rounded-md bg-primary font-medium text-primary-foreground"
      >
        {name.slice(0, 1)}
      </span>
      <span className="truncate font-medium" dir="auto">
        {name}
      </span>
    </span>
  );
}
