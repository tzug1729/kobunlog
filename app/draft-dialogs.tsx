export default function DraftDialogs() {
  return (
    <>
      {' '}
      <dialog id="leave-window" className="paper" aria-labelledby="leave-question">
        <div className="leave-choices">
          <p className="vertical" id="leave-question">
            改めかけのものを捨つるか。
          </p>
          <button id="stay" autoFocus>
            書きつづく
          </button>
          <button id="discard-edit">捨つ</button>
        </div>
      </dialog>
      <dialog
        id="delete-window"
        className="paper"
        aria-labelledby="delete-heading"
        aria-describedby="delete-title delete-identity delete-scope"
      >
        <div className="delete-layout">
          <div className="delete-copy" tabIndex={0}>
            <h2 id="delete-heading" className="vertical">
              文を消す
            </h2>
            <p id="delete-title" className="vertical"></p>
            <p id="delete-identity" className="vertical"></p>
            <p id="delete-scope" className="vertical"></p>
            <p id="delete-status" className="vertical" role="status"></p>
          </div>
          <div className="delete-actions">
            <button id="delete-cancel" type="button" autoFocus>
              取りやむ
            </button>
            <button id="delete-confirm" type="button" disabled>
              消す
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
