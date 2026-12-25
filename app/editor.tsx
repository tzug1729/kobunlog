export default function Editor() {
  return (
    <>
      {' '}
      <section id="write-view" className="workspace" aria-labelledby="write-heading" hidden>
        <aside className="tools editor-tools" aria-label="この文の道具">
          <h1 id="write-heading" className="sr-only">
            書く
          </h1>
          <div id="deleted-editor" hidden>
            <p className="page-status" id="deleted-editor-status" role="status"></p>
            <div className="action-group">
              <button id="copy-deleted" type="button">
                書きかけを写す
              </button>
              <button id="close-deleted" type="button">
                控へを閉づ
              </button>
            </div>
          </div>
          <div id="editor-options">
            <div className="action-group" role="group" aria-label="文を留むるわざ">
              <button id="publish" className="primary" type="button">
                文を掲ぐ
              </button>
              <button id="save" type="button">
                下書きを留む
              </button>
            </div>
            <div className="action-group" role="group" aria-label="人に示す前の確かめ">
              <button id="preview-open" type="button">
                見返す
              </button>
              <button id="preview-close" type="button" hidden>
                筆に戻る
              </button>
              <button
                id="assessment-open"
                type="button"
                title="文より今のことばと仕組みの文を除き、Jevにて確かむ"
              >
                古きことばを確かむ
              </button>
            </div>
          </div>
          <button id="tag-open" type="button" aria-controls="tag-form" aria-expanded="false">
            公開札
          </button>
          <form id="tag-form" hidden>
            <label>
              公開札<textarea id="tag-input" placeholder="月、秋、歌"></textarea>
            </label>
            <p>読点で区切り、各二十字まで。八枚まで。</p>
            <p id="tag-error" role="alert" hidden></p>
            <button className="primary">付ける</button>
            <button type="button" id="tag-close">
              取消
            </button>
          </form>
          <details id="document-info">
            <summary className="vertical">文のこと</summary>
            <div className="document-actions paper">
              <p id="draft-details" className="draft-details vertical"></p>
              <a id="public-version" className="vertical" hidden>
                掲げし文を読む
              </a>
              <button id="edit-delete" type="button">
                文を消す
              </button>
            </div>
          </details>
          <p id="save-status" className="page-status" role="status" aria-live="polite">
            まだ留めず
          </p>
          <div id="check-status" hidden>
            <span id="check-message" role="status" aria-atomic="true"></span>
            <span id="check-actions"></span>
          </div>
        </aside>
        <div className="writing-surface">
          <div className="sheet-modes">
            <button id="focus-mode" type="button" aria-pressed="false">
              筆に集中す
            </button>
            <button id="parallel-mode" type="button" aria-pressed="false">
              並べて見る
            </button>
          </div>
          <div className="format-band" id="format-band">
            <div className="format-dock">
              <button
                id="format-toggle"
                type="button"
                aria-expanded="false"
                aria-controls="format-tools"
              >
                道具を開く
              </button>
              <div
                id="format-tools"
                className="paper"
                role="group"
                aria-label="文を書く道具"
                hidden
              >
                <div id="format-note" role="status"></div>
                <fieldset id="format-toolbar" aria-label="本文の道具">
                  <button type="button" data-format="poem" aria-describedby="poem-tip">
                    歌を添ふ
                  </button>
                  <button type="button" data-format="modern" aria-describedby="modern-tip">
                    今の語を囲む
                  </button>
                  <button type="button" aria-controls="format-inline" aria-expanded="false">
                    飾り
                  </button>
                  <button type="button" aria-controls="format-lines" aria-expanded="false">
                    段落
                  </button>
                  <button type="button" id="undo">
                    前に戻す
                  </button>
                  <button type="button" id="redo">
                    また進む
                  </button>
                  <div id="format-inline" role="group" aria-label="選びし文字">
                    <button type="button" data-format="strong">
                      太くす
                    </button>
                    <button type="button" data-format="emphasis">
                      かたぶく
                    </button>
                    <button type="button" data-format="code">
                      仕組みを囲む
                    </button>
                  </div>
                  <div id="format-lines" role="group" aria-label="行ごとに">
                    <button type="button" data-format="heading">
                      見出し
                    </button>
                    <button type="button" data-format="quote">
                      文を引く
                    </button>
                    <button type="button" data-format="list">
                      箇条に記す
                    </button>
                  </div>
                  <small id="poem-tip">一句ごとに改行す</small>
                  <small id="modern-tip">
                    %%スマホ%%
                    <br />
                    五十字まで
                  </small>
                </fieldset>
              </div>
            </div>
          </div>
          <p id="body-help" className="sr-only">
            文は右より左へ続く。今のことばは %%ことば%% と囲むべし。一囲みは五十字まで。
          </p>
          <div id="editor-fields" className="paper">
            <div className="editor-field title-field">
              <label htmlFor="title">文の名</label>
              <div className="annotated-input">
                <div
                  id="title-highlights"
                  className="input-highlights"
                  aria-hidden="true"
                  hidden
                ></div>
                <textarea
                  id="title"
                  className="vertical title-input"
                  autoComplete="off"
                  spellCheck="false"
                ></textarea>
              </div>
            </div>
            <div className="editor-field">
              <label htmlFor="body">文</label>
              <div className="annotated-input">
                <div
                  id="body-highlights"
                  className="input-highlights"
                  aria-hidden="true"
                  hidden
                ></div>
                <textarea
                  id="body"
                  className="vertical"
                  aria-describedby="body-help check-status"
                  spellCheck="false"
                ></textarea>
              </div>
            </div>
          </div>
          <section id="preview-panel" aria-labelledby="preview-heading" hidden>
            <h2 id="preview-heading" className="surface-label">
              見返す
            </h2>
            <article
              id="preview-reading"
              className="reading paper vertical"
              tabIndex={0}
              aria-label="文のさま"
            >
              <h3 id="preview-title"></h3>
              <p id="preview-tags" className="vertical"></p>
              <div id="preview-body" className="prose"></div>
            </article>
            <p id="empty-preview" className="help" hidden>
              文をしるさば、ここに見ゆ。
            </p>
            <div id="issues" aria-label="書きざまの疑ひ"></div>
          </section>
        </div>
      </section>
    </>
  );
}
