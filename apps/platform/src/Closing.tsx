/*
 * Closing the desktop app, or installing its update, stops every AI at work (DECISIONS.md D202): the person is asked
 * first when there is one, wherever they are in the app. In a browser nothing stops with the page, so nothing is asked.
 */
import { useEffect, useRef } from 'react';
import { atWork } from '@/api';
import { useConfirm } from '@/Confirm';
import { beforeClose, inDesktop } from '@/desktop';
import { useI18n } from '@/i18n/i18n';

let asker: ((why: 'close' | 'update') => Promise<boolean>) | undefined;
/** Whether what runs may be stopped: yes with no AI at work, else the person's answer. */
export const mayStop = (why: 'close' | 'update') => asker?.(why) ?? Promise.resolve(true);

export function AskBeforeClosing() {
  const { t } = useI18n();
  const [dialog, ask] = useConfirm();
  const asking = useRef<Promise<boolean>>(undefined);
  const may = async (why: 'close' | 'update') => {
    const n = await atWork();
    if (!n) return true;
    const lead = t('close_lead', { n });
    return why === 'close'
      ? ask({ title: t('close_title'), lead, yes: t('close_yes'), no: t('close_no') })
      : ask({ title: t('upd_stop_title'), lead, yes: t('upd_stop_yes'), no: t('upd_stop_no') });
  };
  useEffect(() => {
    // the × pressed again while the question is open is the same question
    asker = (why) =>
      (asking.current ??= may(why).finally(() => {
        asking.current = undefined;
      }));
  });
  useEffect(() => {
    if (!inDesktop()) return;
    const listening = beforeClose(() => mayStop('close'));
    return () => {
      asker = undefined;
      void listening.then((stop) => stop());
    };
  }, []);
  return dialog;
}
