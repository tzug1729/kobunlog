'use client';
import { createPortal } from 'react-dom';
import { useEffect, useState } from 'react';

export default function Notice() {
  const [dialog, setDialog] = useState<Element | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    let timer: number;
    const show = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      if (typeof text !== 'string') return;
      setDialog(document.querySelector('dialog[open]'));
      setMessage(text);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(''), Math.max(3600, text.length * 200));
    };
    window.addEventListener('kobunlog:notice', show);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('kobunlog:notice', show);
    };
  }, []);
  const scroll = (
    <div id="scroll-notice" data-react-notice="" hidden={!message}>
      <span id="notice-text" role="status" aria-atomic="true">
        {message}
      </span>
      <button id="notice-close" aria-label="知らせを閉づ" onClick={() => setMessage('')}>
        ×
      </button>
    </div>
  );
  return dialog ? createPortal(scroll, dialog) : scroll;
}
