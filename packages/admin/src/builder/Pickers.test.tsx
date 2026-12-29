import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBuilder } from '@craeftware/schema';
import { newQueryClient, Providers } from '@/app/Providers';
import { mockApi } from '@/test/render';
import { BlockPicker } from './Pickers';

afterEach(() => vi.unstubAllGlobals());

const open = async () => {
  const { blocks, categories } = createBuilder({ library: 'full' });
  mockApi({ 'GET /api/admin/schema': () => ({ pages: [], collections: [], builder: { blocks, categories } }) });
  localStorage.setItem('fk-admin-locale', 'fr');
  const pick = vi.fn();
  render(
    <Providers client={newQueryClient()}>
      <BlockPicker open onClose={() => {}} onPick={pick} />
    </Providers>,
  );
  return { pick, search: await screen.findByRole('textbox', { name: 'Rechercher un bloc' }) };
};
const names = () => screen.getAllByRole('listitem').map((x) => x.querySelector('.font-medium')?.textContent);

describe('the block picker', () => {
  it('shows every block in its group, with a preview', async () => {
    await open();
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(
      expect.arrayContaining([
        ...['Bandeau et appel à l’action', 'Galerie et cartes'],
        ...['Questions et témoignages', 'Chiffres, logos et carte'],
      ]),
    );
    expect(names()).toHaveLength(createBuilder({ library: 'full' }).blocks.length);
    for (const item of screen.getAllByRole('listitem')) expect(item.querySelector('svg')).toBeTruthy();
  });

  it('finds a block by its name, its description or its group, accents or not, and adds the first on Enter', async () => {
    const { pick, search } = await open();
    fireEvent.change(search, { target: { value: 'temoignage' } });
    expect(names()).toEqual(['Questions fréquentes', 'Témoignages']);
    fireEvent.change(search, { target: { value: 'legendes' } });
    expect(names()).toEqual(['Galerie']);
    fireEvent.submit(search.closest('form')!);
    expect(pick).toHaveBeenCalledWith('gallery');
  });

  it('says when nothing matches', async () => {
    const { pick, search } = await open();
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('Aucun bloc ne correspond.')).toBeTruthy();
    fireEvent.submit(search.closest('form')!);
    expect(pick).not.toHaveBeenCalled();
  });
});
