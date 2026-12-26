'use client';
import { useLayoutEffect, useRef, useState } from 'react';
import { formatCount } from '../shared/content';
import { useApplication } from './application';

export default function ReadingDialogs() {
  const { guide } = useApplication();
  const [index, setIndex] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const page = useRef<HTMLElement>(null);
  const [heading, body] = guide?.pages[index] ?? ['', ''];
  function focusPage() {
    if (!page.current) return;
    page.current.scrollLeft = 0;
    page.current.focus();
  }
  useLayoutEffect(() => {
    if (!guide) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    focusPage();
  }, [guide, index]);
  return (
    <>
      {' '}
      <dialog
        ref={dialog}
        onClose={() => document.querySelector<HTMLElement>('#header-tools summary')?.focus()}
        id="guide-window"
        className="paper"
        aria-labelledby="guide-heading"
      >
        <header className="dialog-header">
          <h2 id="guide-heading" className="vertical">
            手引き
          </h2>
          <button id="guide-close" onClick={() => dialog.current?.close()} type="button">
            閉づ
          </button>
          <button id="guide-refresh" onClick={focusPage} type="button">
            読み直す
          </button>
        </header>
        <article id="guide-page" ref={page} className="vertical" tabIndex={0} aria-live="polite">
          <h3 id="guide-title">{heading}</h3>
          <p id="guide-text">
            {guide?.unlimited
              ? body.replace(
                  '古文の確かめは一日五度まで。',
                  'この名では古文の確かめに数の限りなし。',
                )
              : body}
          </p>
        </article>
        <div className="guide-navigation" role="group" aria-label="手引きの頁">
          <button
            id="guide-previous"
            disabled={index === 0}
            onClick={() => setIndex(index - 1)}
            type="button"
          >
            前の頁へ
          </button>
          <p id="guide-position" className="vertical" role="status">
            {guide && formatCount(index + 1) + '／' + formatCount(guide.pages.length)}
          </p>
          <button
            id="guide-next"
            disabled={!guide || index >= guide.pages.length - 1}
            onClick={() => setIndex(index + 1)}
            type="button"
          >
            次の頁へ
          </button>
        </div>
      </dialog>
    </>
  );
}
