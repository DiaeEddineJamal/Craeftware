/* What a screen reader says while something is moved with the keyboard: dnd-kit's own words are in English only. */
import type { Announcements, ScreenReaderInstructions, UniqueIdentifier } from '@dnd-kit/core';
import { useI18n } from '@/i18n/i18n';

export function useDragMessages(nameOf: (id: UniqueIdentifier) => string): {
  announcements: Announcements;
  screenReaderInstructions: ScreenReaderInstructions;
} {
  const { t } = useI18n();
  return {
    screenReaderInstructions: { draggable: t('drag_how') },
    announcements: {
      onDragStart: ({ active }) => t('drag_taken', { name: nameOf(active.id) }),
      onDragOver: ({ active, over }) =>
        over && over.id !== active.id ? t('drag_over', { name: nameOf(active.id), other: nameOf(over.id) }) : undefined,
      onDragEnd: ({ active }) => t('drag_dropped', { name: nameOf(active.id) }),
      onDragCancel: ({ active }) => t('drag_cancelled', { name: nameOf(active.id) }),
    },
  };
}
