/*
 * What is typed while a save, a publication or a withdrawal is on its way stays in the editor.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { Providers, newQueryClient } from '@/app/Providers';
import type { DocStatus } from './status';
import { useDraft, type Saved } from './useDraft';

const out = (value: string, base: string, state: DocStatus['state']): Saved<string> => ({
  value,
  base,
  status: { state, updatedAt: null, updatedBy: null, publishedAt: null },
});

function start() {
  const answer: Record<string, (v: Saved<string>) => void> = {};
  const wait = (k: string) => () => new Promise<Saved<string>>((r) => (answer[k] = r));
  function Editor() {
    const [value, setValue] = useState('one');
    const draft = useDraft<string>({
      value,
      initial: out('one', 'b1', 'published'),
      replace: setValue,
      requests: { save: wait('save'), publish: wait('publish'), unpublish: wait('unpublish'), load: wait('load') },
    });
    return (
      <>
        <input aria-label="text" value={value} onChange={(e) => setValue(e.target.value)} />
        <button onClick={() => void draft.publish()}>publish</button>
        <button onClick={() => void draft.unpublish!()}>unpublish</button>
        <output>{draft.dirty ? 'unsaved' : 'saved'}</output>
      </>
    );
  }
  render(
    <Providers client={newQueryClient()}>
      <Editor />
    </Providers>,
  );
  const input = () => screen.getByLabelText<HTMLInputElement>('text');
  return {
    text: () => input().value,
    type: (value: string) => fireEvent.change(input(), { target: { value } }),
    click: (name: string) => fireEvent.click(screen.getByText(name)),
    reply: (k: string, v: Saved<string>) => act(async () => answer[k]!(v)),
  };
}

it('keeps what is typed while the draft is saved and then published', async () => {
  const x = start();
  x.type('two');
  x.click('publish');
  x.type('two and more');
  await x.reply('save', out('two', 'b2', 'changed'));
  await x.reply('publish', out('two', 'b2', 'published'));
  expect(x.text()).toBe('two and more');
  expect(screen.getByRole('status').textContent).toBe('unsaved');
});

it('keeps what is typed while a saved draft is published, and shows what a hook changed otherwise', async () => {
  const x = start();
  x.click('publish');
  x.type('typed meanwhile');
  await x.reply('publish', out('one', 'b1', 'published'));
  expect(x.text()).toBe('typed meanwhile');
  x.type('three');
  x.click('publish');
  await x.reply('save', out('Three', 'b3', 'changed'));
  await x.reply('publish', out('Three!', 'b4', 'published'));
  expect(x.text()).toBe('Three!');
});

it('keeps what is typed while the document is taken off the site', async () => {
  const x = start();
  x.click('unpublish');
  await x.reply('load', out('one', 'b1', 'published'));
  x.type('typed meanwhile');
  await x.reply('unpublish', out('one', 'b1', 'offline'));
  expect(x.text()).toBe('typed meanwhile');
});
