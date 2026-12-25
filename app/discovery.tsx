export default function Discovery() {
  return (
    <>
      {' '}
      <dialog id="finder" className="index-window paper" aria-labelledby="find-heading">
        <form id="find-form">
          <h2 id="find-heading">文を探す</h2>
          <label>
            語句・作者
            <input id="find-word" maxLength={160} autoComplete="off" />
          </label>
          <label>
            公開札
            <input id="find-tag" maxLength={40} autoComplete="off" />
          </label>
          <p id="find-error" role="alert" hidden>
            札は一枚、二十字まで
          </p>
          <button className="primary">探す</button>
          <button type="button" data-dismiss>
            閉じる
          </button>
        </form>
      </dialog>
      <dialog id="tag-window" className="index-window paper" aria-labelledby="tag-heading">
        <form id="tag-form">
          <h2 id="tag-heading">公開札</h2>
          <label>
            投稿時に公開するタグ<textarea id="tag-input" placeholder="月、秋、歌"></textarea>
          </label>
          <p>読点で区切り、各二十字まで。八枚まで。</p>
          <p id="tag-error" role="alert" hidden></p>
          <button className="primary">付ける</button>
          <button type="button" data-dismiss>
            閉じる
          </button>
        </form>
      </dialog>
      <dialog id="share-window" className="index-window paper" aria-label="共有">
        <label>
          文のリンク
          <input id="share-link" readOnly />
        </label>
        <button data-dismiss>閉じる</button>
      </dialog>
    </>
  );
}
