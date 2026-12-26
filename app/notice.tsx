'use client';
import { createPortal } from 'react-dom';
import { useEffect } from 'react';
import { useApplication } from './application';

export default function Notice() {
  const { notice, dismiss } = useApplication();
  const dialog = notice?.dialog;
  const message = notice?.message ?? '';
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(dismiss, Math.max(3600, message.length * 200));
    dialog?.addEventListener('close', dismiss);
    return () => {
      window.clearTimeout(timer);
      dialog?.removeEventListener('close', dismiss);
    };
  }, [dialog, notice, message, dismiss]);
  const scroll = (
    <div id="scroll-notice" hidden={!message}>
      <span id="notice-text" role="status" aria-atomic="true">
        {message}
      </span>
      <button id="notice-close" aria-label="知らせを閉づ" onClick={dismiss}>
        ×
      </button>
    </div>
  );
  return dialog ? createPortal(scroll, dialog) : scroll;
}
