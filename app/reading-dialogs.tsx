export default function ReadingDialogs() {
  return (
    <>
      {' '}
      <dialog id="guide-window" className="paper" aria-labelledby="guide-heading">
        <header className="dialog-header">
          <h2 id="guide-heading" className="vertical">
            手引き
          </h2>
          <button id="guide-close" type="button">
            閉づ
          </button>
          <button id="guide-refresh" type="button">
            読み直す
          </button>
        </header>
        <article id="guide-page" className="vertical" tabIndex={0} aria-live="polite">
          <h3 id="guide-title"></h3>
          <p id="guide-text"></p>
        </article>
        <div className="guide-navigation" role="group" aria-label="手引きの頁">
          <button id="guide-previous" type="button">
            前の頁へ
          </button>
          <p id="guide-position" className="vertical" role="status"></p>
          <button id="guide-next" type="button">
            次の頁へ
          </button>
        </div>
      </dialog>
    </>
  );
}
