'use client';
import { useCommands, useScreen } from './application';
import { Article, ReactionButtons } from './reading-content';
import Catalogue from './catalogue';
import Image from 'next/image';
export default function Reading() {
  const screen = useScreen();
  const commands = useCommands();
  return (
    <>
      {' '}
      <section
        id="list-view"
        className="workspace"
        aria-labelledby="list-heading"
        hidden={screen !== 'list'}
      >
        <aside className="tools search-panel" aria-label="記事の検索と栞">
          <div className="search-heading">
            <h1 id="list-heading">文ども</h1>
            <button
              id="bookmarks"
              onClick={commands['bookmarks']}
              type="button"
              aria-pressed="false"
              aria-label="この端末の栞を開く"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24">
                <path d="M5 3h14v18l-7-5-7 5z" />
              </svg>
              栞
            </button>
          </div>
          <form
            id="find-form"
            onSubmit={commands['find-form']}
            role="search"
            aria-label="公開された文を探す"
          >
            <label>
              語句・作者
              <input
                id="find-word"
                maxLength={160}
                autoComplete="off"
                enterKeyHint="search"
                placeholder="題・本文・作者名"
              />
            </label>
            <label>
              公開札
              <input
                id="find-tag"
                maxLength={40}
                autoComplete="off"
                enterKeyHint="search"
                placeholder="日記、歌など一枚"
              />
            </label>
            <div className="search-commands">
              <button id="find-submit" className="primary" type="submit">
                <Image unoptimized alt="" width={34} height={34} src="/art/dictionary.webp" />
                探す
              </button>
              <button id="clear-filter" onClick={commands['clear-filter']} type="button">
                解除
              </button>
            </div>
          </form>
          <p id="find-error" role="alert" hidden>
            札は一枚、二十字まで
          </p>
          <p id="posts-status" className="page-status" role="status"></p>
          <p id="list-help" className="sr-only">
            題を押して文を開くべし。
          </p>
        </aside>
        <Catalogue />
      </section>
      <section
        id="read-view"
        className="workspace"
        aria-labelledby="read-heading"
        hidden={screen !== 'read'}
      >
        <div className="tools">
          <div className="page-heading">
            <div className="page-heading-actions">
              <a id="read-back" className="vertical" href="#list">
                文どもへ
              </a>
              <button id="bookmark" onClick={commands['bookmark']} aria-pressed="false">
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M5 3h14v18l-7-5-7 5z" />
                </svg>
                栞
              </button>
              <button id="share" onClick={commands['share']}>
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M12 15V2m-5 5 5-5 5 5M6 10H3v11h18V10h-3" />
                </svg>
                共有
              </button>
              <ReactionButtons />
              <button
                id="reaction-refresh"
                onClick={commands['reaction-refresh']}
                type="button"
                hidden
              >
                読み直す
              </button>
            </div>
            <p id="read-status" className="page-status" role="status"></p>
          </div>
          <p id="read-help" className="sr-only">
            文は右より左へ続く。左右へたどりて読むべし。
          </p>
        </div>
        <div className="reading-shell paper" hidden>
          <article
            id="reading"
            className="reading vertical"
            tabIndex={0}
            aria-describedby="read-help"
          >
            <Article />
          </article>
        </div>
      </section>
    </>
  );
}
