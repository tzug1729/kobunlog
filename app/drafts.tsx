'use client';
import { useCommands, useScreen, useApplication } from './application';
import { Prose } from './prose';
export default function Drafts() {
  const screen = useScreen();
  const commands = useCommands();
  const { drafts } = useApplication();
  return (
    <>
      {' '}
      <section
        id="drafts-view"
        className="workspace"
        aria-label="文の管理"
        hidden={screen !== 'drafts'}
      >
        <div className="tools">
          <div className="page-heading">
            <div className="page-heading-actions">
              <button
                id="new-draft"
                onClick={commands['new-draft']}
                className="primary"
                type="button"
              >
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
            <div id="drafts" tabIndex={0} role="region" aria-label="文の管理">
              {drafts.map((draft) => (
                <article key={draft.id} className="draft-row">
                  <a className="draft-link" href={'#draft-' + draft.id}>
                    <div className="article-title">
                      <h2 className="vertical" title={draft.title} aria-label={draft.title}>
                        {Array.from(draft.title).length > 20
                          ? Array.from(draft.title).slice(0, 19).join('') + '…'
                          : draft.title}
                      </h2>
                      <p
                        className={
                          'author vertical draft-state' + (draft.published ? ' published' : '')
                        }
                      >
                        {draft.published
                          ? draft.local
                            ? '掲げし文・改めは手もとのみ'
                            : '掲げし文'
                          : draft.local
                            ? '手もとの控へ'
                            : '下書き'}
                      </p>
                      <p className="article-dates vertical">{draft.details}</p>
                    </div>
                    <div className="vertical excerpt prose">
                      {draft.body ? <Prose source={draft.body} limit={70} /> : '白紙の文'}
                    </div>
                    <span className="vertical read-more">
                      {draft.published ? '改む' : '書きつづく'}
                    </span>
                  </a>
                  {draft.remove && (
                    <button
                      type="button"
                      className="draft-delete"
                      data-draft-id={draft.id}
                      aria-label={'「' + draft.identity + '」を消す'}
                      onClick={(event) => draft.remove?.(event.currentTarget)}
                    >
                      消す
                    </button>
                  )}
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
