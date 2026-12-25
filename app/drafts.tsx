export default function Drafts() {
  return (
    <>
      {' '}
      <section id="drafts-view" className="workspace" aria-labelledby="drafts-heading" hidden>
        <div className="tools">
          <div className="page-heading">
            <div className="page-heading-actions">
              <h1 id="drafts-heading">わが文</h1>
              <button id="new-draft" className="primary" type="button">
                新しく書く
              </button>
            </div>
            <p id="drafts-status" className="page-status" role="status"></p>
          </div>
          <div className="drafts-controls">
            <a className="vertical" href="#categories">
              下書きの分類
            </a>
            <p id="cloud-state" className="sr-only">
              下書き
            </p>
          </div>
        </div>
        <div className="drafts-paper paper">
          <div className="drafts-list-area">
            <p id="empty-drafts" className="list-state">
              いまだ文なし。「新しく書く」より始むべし。
            </p>
            <div id="drafts" tabIndex={0} role="region" aria-label="わが文"></div>
          </div>
        </div>
      </section>
    </>
  );
}
