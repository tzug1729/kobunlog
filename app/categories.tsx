export default function Categories() {
  return (
    <>
      {' '}
      <section className="paper" id="categories-view" aria-labelledby="cat-heading" hidden>
        <h1 id="cat-heading">文の類</h1>

        <button type="button" id="cat-add" className="primary">
          類を加ふ
        </button>
        <button type="button" id="cat-reload" hidden>
          読み直す
        </button>
        <p id="cat-status" role="status"></p>
        <form id="cat-form" hidden noValidate>
          <label htmlFor="cat-name">類の名</label>
          <input id="cat-name" required autoComplete="off" placeholder="日記、随筆、歌など" />
          <button type="submit" className="primary">
            留む
          </button>
          <button type="button" id="cat-close">
            やむ
          </button>
          <div id="cat-drafts" role="group" aria-label="この類に入るる文"></div>
        </form>
        <div id="cat-list"></div>
      </section>
    </>
  );
}
