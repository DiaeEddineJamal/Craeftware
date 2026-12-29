/* A large text pasted in the message box (D152): attached as a file, opened, put back or removed. */
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { A, box, fakeServer, openSinopis, P } from '@/test/sinopis';
import { readDraft } from './drafts';
import { isLargePaste, MAX_MESSAGE } from './Paste';

vi.mock('shiki', () => ({ createHighlighter: () => new Promise(() => {}) }));
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => <span /> }));
vi.mock('@craeftware/ui/rare/matrix-orb', () => ({ default: () => <span /> }));
MotionGlobalConfig.skipAnimations = true;
beforeEach(() => localStorage.setItem('fk-platform-locale', 'en'));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});
const paste = async (pasted: string) =>
  fireEvent.paste(await box(), { clipboardData: { files: [], getData: () => pasted } });
const open = (
  pasted: string,
  upload: () => unknown = () => ({ upload: 'aaaaaaaa-pasted-text-1.txt', name: 'x', size: 9 }),
) => {
  fakeServer(({ url }) => {
    if (url.includes('/atelier/uploads')) return upload();
    if (url.includes('/atelier/pasted/')) return { text: pasted };
    return undefined;
  });
  openSinopis(A);
};

describe('a large pasted text', () => {
  it('is attached, opens, and goes back into the message', async () => {
    const pasted = Array.from({ length: 90 }, (_, i) => `line ${i}`).join('\n');
    open(pasted);
    await paste(pasted);
    fireEvent.click(await screen.findByRole('button', { name: 'Pasted text' }));
    expect(await screen.findByText(/line 0[\s\S]*line 89/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Put back in the message' }));
    await waitFor(async () => expect((await box()).value).toBe(pasted));
    expect(readDraft(`${P}:${A}`).items).toEqual([]);
  });

  it('stays a file when it is longer than a message can be', async () => {
    const pasted = 'x'.repeat(MAX_MESSAGE + 1);
    open(pasted);
    await paste(pasted);
    fireEvent.click(await screen.findByRole('button', { name: 'Pasted text' }));
    await screen.findByText(pasted);
    expect(screen.getByRole('button', { name: 'Put back in the message' })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove from the message' }).at(-1)!);
    expect(readDraft(`${P}:${A}`).items).toEqual([]);
  });

  it('is not lost when it cannot be attached, and a short one is left to the box', async () => {
    const pasted = 'y'.repeat(5000);
    open(pasted, () => new Response(JSON.stringify({ error: 'upload_size' }), { status: 400 }));
    await paste(pasted);
    await waitFor(async () => expect((await box()).value).toBe(pasted));
    expect(isLargePaste('a sentence')).toBe(false);
  });
});
