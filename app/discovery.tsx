export default function Discovery() {
  return (
    <>
      {' '}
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
