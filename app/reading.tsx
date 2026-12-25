import Image from 'next/image';
export default function Reading() {
  return (
    <>
      {' '}
      <section id="list-view" className="workspace" aria-labelledby="list-heading">
        <div className="tools">
          <div className="page-heading">
            <div className="page-heading-actions">
              <h1 id="list-heading">文ども</h1>
              <button id="find-open" aria-label="公開された文を探す" aria-haspopup="dialog">
                <Image unoptimized alt="" width={38} height={38} src="/art/dictionary.webp" />
                探す
              </button>
              <button id="bookmarks" aria-pressed="false" aria-label="この端末の栞を開く">
                栞
              </button>
              <button id="clear-filter" hidden>
                すべて
              </button>
            </div>
            <p id="posts-status" className="page-status" role="status"></p>
          </div>
          <p id="list-help" className="sr-only">
            左右へたどり、文を選ぶべし。
          </p>
        </div>
        <div className="list-paper paper">
          <p id="empty-posts" className="list-state" hidden>
            掲げし文、いまだなし。
          </p>
          <div
            id="articles"
            role="region"
            tabIndex={0}
            aria-labelledby="list-heading"
            aria-describedby="list-help"
          ></div>
        </div>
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
