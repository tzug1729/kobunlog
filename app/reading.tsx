import Catalogue from './catalogue';
import Image from 'next/image';
export default function Reading() {
  return (
    <>
      {' '}
      <section id="list-view" className="workspace" aria-labelledby="list-heading">
        <aside className="tools search-panel" aria-label="記事の検索と栞">
          <div className="search-heading">
            <h1 id="list-heading">文ども</h1>
            <button
              id="bookmarks"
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
          <form id="find-form" role="search" aria-label="公開された文を探す">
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
              <button id="clear-filter" type="button">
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
      <section id="read-view" className="workspace" aria-labelledby="read-heading" hidden>
        <div className="tools">
          <div className="page-heading">
            <div className="page-heading-actions">
              <h1>文を読む</h1>
              <button id="bookmark" aria-pressed="false" disabled>
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M5 3h14v18l-7-5-7 5z" />
                </svg>
                栞
              </button>
              <button id="share" disabled>
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M12 15V2m-5 5 5-5 5 5M6 10H3v11h18V10h-3" />
                </svg>
                共有
              </button>
            </div>
            <p id="read-status" className="page-status" role="status"></p>
          </div>
          <p id="read-help" className="sr-only">
            文は右より左へ続く。左右へたどりて読むべし。
          </p>
        </div>
        <div className="reading-shell paper" hidden>
          <aside className="reaction-bar" aria-label="文への心">
            <div id="reaction-buttons"></div>
            <button
              id="reaction-add"
              aria-controls="reaction-window"
              type="button"
              aria-haspopup="dialog"
            >
              心を添ふ
            </button>
          </aside>
          <article
            id="reading"
            className="reading vertical"
            tabIndex={0}
            aria-describedby="read-help"
          >
            <div className="read-title">
              <h1 id="read-heading" className="vertical"></h1>
              <a id="read-author" className="author vertical"></a>
              <p id="read-dates" className="article-dates vertical"></p>
              <div id="read-tags" className="tag-list"></div>
            </div>
            <div id="read-body" className="prose"></div>
          </article>
        </div>
      </section>
    </>
  );
}
