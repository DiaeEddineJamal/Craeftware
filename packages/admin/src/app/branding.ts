/*
 * The client's name, logo and colour, from the public bootstrap: available before sign-in, so the
 * sign-in page already wears the client's colours.
 */
import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '@/api/client';
import { useTheme } from '@frescokit/ui/theme/theme';

export type Brand = { name: string; logo?: string; colors?: Record<string, string>; font?: string };

export function useBranding(): Brand | undefined {
  const { setBrand } = useTheme();
  const { data } = useQuery({
    queryKey: ['bootstrap-brand'],
    queryFn: async () => (await api<{ brand: Brand }>('/api/public/bootstrap')).brand,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (data) {
      setBrand(data.colors?.primary);
      document.title = data.name;
    }
  }, [data, setBrand]);
  return data;
}
