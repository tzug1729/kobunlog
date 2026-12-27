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
        className="paper"
        id="categories-view"
        aria-labelledby="cat-heading"
        hidden={screen !== 'categories'}
      >
        <h1 id="cat-heading" tabIndex={-1}>
          下書きの分類
        </h1>

        <button type="button" id="cat-add" className="primary">
          分類を設く
        </button>
        <button type="button" id="cat-reload" hidden>
          読み直す
        </button>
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
        <div id="cat-list">
          {categories?.rows.map((row) => (
            <div key={row.id}>
              {row.name}
              <button
                type="button"
                aria-label={row.name + 'を改む'}
                onClick={(event) => row.edit(event.currentTarget)}
              >
                改む
              </button>
              <small>文　{row.count}</small>
              {row.drafts.map((draft) => (
                <a key={draft.id} href={'#draft-' + draft.id}>
                  <ShortTitle title={draft.title} />
                </a>
              ))}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
