export default function ReadingDialogs() {
  return (
    <>
      {' '}
      <dialog id="reaction-window" className="paper" aria-labelledby="reaction-heading">
        <header className="dialog-header">
          <h2 id="reaction-heading" className="vertical">
            心を添ふ
          </h2>
          <button id="reaction-close" type="button">
            閉づ
          </button>
          <button id="reaction-refresh" type="button">
            読み直す
          </button>
        </header>
        <div
          id="reaction-choices"
          role="group"
          aria-label="心を選ぶ。再び押して取り消す"
          className="reaction-choices"
        ></div>
        <p id="reaction-dialog-status" className="vertical" role="status"></p>
      </dialog>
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
