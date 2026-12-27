'use client';
import { useApplication, useScreen } from './application';
function ShortTitle({ title }: { title: string }) {
  const text = title.trim() || '名なき文';
  const chars = Array.from(text);
  return <span title={text}>{chars.length > 20 ? chars.slice(0, 19).join('') + '…' : text}</span>;
}
export default function Categories() {
  const screen = useScreen();
  const { categories, choices } = useApplication();
  return (
    <>
      {' '}
      <section
        className="workspace"
        id="categories-view"
        aria-labelledby="cat-heading"
        hidden={screen !== 'categories'}
      >
        <div className="tools">
          <h1 className="vertical" id="cat-heading" tabIndex={-1}>
            下書きの分類
          </h1>

          <button type="button" id="cat-add" className="primary">
            分類を設く
          </button>
          <button type="button" id="cat-reload" hidden>
            読み直す
          </button>
        </div>
        <div className="paper drafts-paper category-paper">
          <p id="cat-status" role="status"></p>
          <form id="cat-form" hidden noValidate>
            <label htmlFor="cat-name">分類名</label>
            <input id="cat-name" required autoComplete="off" placeholder="日記、随筆、歌など" />
            <button type="submit" className="primary">
              留む
            </button>
            <button type="button" id="cat-close">
              やむ
            </button>
            <div id="cat-drafts" role="group" aria-label="分かつべき下書き">
              {choices && (choices.drafts.length ? '分かつべき下書き' : '文いまだなし。')}
              {choices?.drafts.map((draft) => (
                <label key={draft.id}>
                  <input
                    type="checkbox"
                    name="draft"
                    value={draft.id}
                    defaultChecked={choices.selected.has(draft.id)}
                  />
                  <ShortTitle title={draft.title} />
                </label>
              ))}
            </div>
          </form>
          <div id="cat-list" role="region" aria-label="分類の一覧" tabIndex={0}>
            {categories?.rows.map((row) => (
              <div key={row.id}>
                <span className="cat-title">{row.name}</span>
                <small>文　{row.count}</small>
                <a href={`/admin/categories?edit=${row.id}`} aria-label={row.name + 'を改む'}>
                  改む
                </a>
                <button
                  type="button"
                  data-category-id={row.id}
                  aria-label={row.name + 'を消す'}
                  aria-haspopup="dialog"
                >
                  消す
                </button>
                {row.drafts.map((draft) => (
                  <a key={draft.id} href={'#draft-' + draft.id}>
                    <ShortTitle title={draft.title} />
                  </a>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>
      <dialog
        id="cat-delete-window"
        className="paper"
        aria-labelledby="cat-delete-heading"
        aria-describedby="cat-delete-name cat-delete-scope"
      >
        <div className="delete-layout">
          <div className="delete-copy" tabIndex={0}>
            <h2 className="vertical" id="cat-delete-heading">
              分類を消す
            </h2>
            <p className="vertical" id="cat-delete-name"></p>
            <p className="vertical" id="cat-delete-scope">
              この分類のみを消す。文もほかの分類も残る。元へ戻し得ず。
            </p>
            <p className="vertical" id="cat-delete-status" role="status"></p>
          </div>
          <div className="delete-actions">
            <button type="button" id="cat-cancel">
              取りやむ
            </button>
            <button type="button" id="cat-confirm">
              消す
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
