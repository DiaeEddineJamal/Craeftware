/* beUI's Chat App shell (D131), its Thinking Shimmer and its Image Generation path. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MotionGlobalConfig } from 'motion/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAnimatedSidebar } from '@craeftware/ui/motion/animated-sidebar';
import { ImageGeneration as MotionImageGeneration } from '@craeftware/ui/motion/image-generation';
import { TEXT_SHIMMER_KEYFRAMES } from '@craeftware/ui/lib/text-shimmer';
import { ChatApp } from './chat-app';
import { ImageGeneration } from './image-generation';
import { ThinkingShimmer } from './loading-states/thinking-shimmer';

// happy-dom cancels motion's animations: skip them, as the platform's tests do
MotionGlobalConfig.skipAnimations = true;

/** A ResizeObserver the test drives: `resize(width)` reports the shell's new width. */
let observed: ((entries: { contentRect: { width: number } }[]) => void) | undefined;
function resize(width: number) {
  act(() => observed?.([{ contentRect: { width } }]));
}

beforeEach(() => {
  observed = undefined;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: typeof observed) {
        observed = callback;
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function SidebarState() {
  const { open } = useAnimatedSidebar();
  return <p>{open ? 'open' : 'folded'}</p>;
}

describe('the Chat App shell', () => {
  it('carries the sidebar width it is given and a rounded, bordered frame', () => {
    const { container } = render(
      <ChatApp sidebarWidth="16rem" className="h-96">
        <SidebarState />
      </ChatApp>,
    );
    const shell = container.firstElementChild as HTMLElement;
    expect(shell.style.getPropertyValue('--sidebar-width')).toBe('16rem');
    expect(shell.className).toContain('h-96');
    expect(shell.className).toContain('rounded-2xl');
  });

  it('folds the sidebar when the shell gets too narrow for both panes, and brings it back when it widens', () => {
    const onOpenChange = vi.fn();
    render(
      <ChatApp onOpenChange={onOpenChange}>
        <SidebarState />
      </ChatApp>,
    );
    resize(900);
    expect(screen.getByText('open')).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
    resize(500);
    expect(screen.getByText('folded')).toBeTruthy();
    resize(800);
    expect(screen.getByText('open')).toBeTruthy();
    expect(onOpenChange.mock.calls).toEqual([[false], [true]]);
  });

  it('leaves a controlled sidebar to its owner', () => {
    const onOpenChange = vi.fn();
    render(
      <ChatApp open onOpenChange={onOpenChange}>
        <SidebarState />
      </ChatApp>,
    );
    expect(observed).toBeUndefined();
    expect(screen.getByText('open')).toBeTruthy();
  });

  it('honours the width it is told to fold under', () => {
    render(
      <ChatApp collapseSidebarBelow={1000}>
        <SidebarState />
      </ChatApp>,
    );
    resize(900);
    expect(screen.getByText('folded')).toBeTruthy();
  });

  it('leaves "[" and Ctrl+B to the sidebar around it when nested (Craeftware D132)', () => {
    render(
      <ChatApp keyboardShortcuts={false}>
        <SidebarState />
      </ChatApp>,
    );
    fireEvent.keyDown(window, { key: '[' });
    fireEvent.keyDown(window, { key: 'b', ctrlKey: true });
    expect(screen.getByText('open')).toBeTruthy();
  });
});

describe('the waiting line', () => {
  it('shimmers the text it is given, or the catalogue’s “thinking”, and stops under reduced motion', () => {
    const { container, rerender } = render(<ThinkingShimmer labels={{ thinking: 'Réflexion…' }} />);
    expect(container.textContent).toContain('Réflexion…');
    expect(container.querySelector('.beui-text-shimmer')).not.toBeNull();
    rerender(<ThinkingShimmer>Lecture du projet</ThinkingShimmer>);
    expect(container.textContent).toContain('Lecture du projet');
    expect(TEXT_SHIMMER_KEYFRAMES).toContain(
      '@media (prefers-reduced-motion: reduce){.beui-text-shimmer{animation:none !important}}',
    );
  });
});

describe('Image Generation at beUI’s agents path', () => {
  it('is the one copy already in the repository (D114), not a second one', () => {
    expect(ImageGeneration).toBe(MotionImageGeneration);
  });
});
