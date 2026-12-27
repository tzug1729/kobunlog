'use client';
import { createPortal } from 'react-dom';
import { useEffect, useRef } from 'react';
import { useApplication } from './application';

export default function Notice() {
  const { notice, dismiss } = useApplication();
  const text = useRef<HTMLSpanElement>(null);
  const dialog = notice?.dialog;
  const message = notice?.message ?? '';
  useEffect(() => {
    if (!notice) return;
    if (text.current) text.current.scrollLeft = 0;
    const timer = window.setTimeout(dismiss, Math.max(3600, message.length * 200));
    dialog?.addEventListener('close', dismiss);
    return () => {
      window.clearTimeout(timer);
      dialog?.removeEventListener('close', dismiss);
    };
  }, [dialog, notice, message, dismiss]);
  const scroll = (
    <div id="scroll-notice" data-long={message.length > 21 ? '' : undefined} hidden={!message}>
      <span ref={text} id="notice-text" role="status" aria-atomic="true">
        {message}
      </span>
      <button id="notice-close" type="button" aria-label="知らせを閉づ" onClick={dismiss}>
        閉づ
      </button>
    </div>
  );
  return dialog ? createPortal(scroll, dialog) : scroll;
}
