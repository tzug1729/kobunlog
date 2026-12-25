'use client';
import { useEffect, useState } from 'react';

export default function Notice() {
  const [message, setMessage] = useState('');
  useEffect(() => {
    let timer: number;
    const show = (event: Event) => {
      const text = (event as CustomEvent<string>).detail;
      if (typeof text !== 'string') return;
      setMessage(text);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage(''), 3600);
    };
    window.addEventListener('kobunlog:notice', show);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('kobunlog:notice', show);
    };
  }, []);
  return (
    <div id="scroll-notice" data-react-notice="" hidden={!message}>
      <span id="notice-text" role="status" aria-atomic="true">
        {message}
      </span>
      <button id="notice-close" aria-label="知らせを閉じる" onClick={() => setMessage('')}>
        ×
      </button>
    </div>
  );
}
