import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CPSection } from '@craeftware/schema';
import { useUndo } from './Builder';
import { applyEdit } from './LiveCanvas';

const doc = (): CPSection[] => [
  {
    id: 's1',
    layout: '1',
    bg: 'white',
    space: 'md',
    width: 'wide',
    valign: 'top',
    columns: [[{ id: 'b1', type: 'cards', data: { title: 'A', items: [{ title: 'x' }, { title: 'y' }] } }]],
  },
];

describe('the live canvas', () => {
  it('applies text typed in the page, and ignores anything malformed', () => {
    expect(applyEdit(doc(), 'b1', 'title', 'B')[0]!.columns[0]![0]!.data.title).toBe('B');
    expect(applyEdit(doc(), 'b1', 'items.1.title', 'z')[0]!.columns[0]![0]!.data.items[1].title).toBe('z');
    expect(applyEdit(doc(), 'b1', 'items.9.title', 'z')).toEqual(doc());
    expect(applyEdit(doc(), 'b1', '__proto__.x', 'z')).toEqual(doc());
    expect(applyEdit(doc(), 'nope', 'title', 'z')).toEqual(doc());
  });

  it('undoes and redoes, keystrokes in one field being one step', () => {
    const { result } = renderHook(() => useUndo('a'));
    act(() => result.current.set('ab', 'f'));
    act(() => result.current.set('abc', 'f'));
    act(() => result.current.set('X'));
    act(() => result.current.undo());
    expect(result.current.value).toBe('abc');
    act(() => result.current.undo());
    expect(result.current.value).toBe('a');
    act(() => result.current.redo());
    expect(result.current.value).toBe('abc');
  });
});
