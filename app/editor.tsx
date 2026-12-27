'use client';
import { useCommands, useScreen } from './application';
import { TagItems, PreviewBody, PreviewIssues } from './reading-content';
export default function Editor() {
  const screen = useScreen();
  const commands = useCommands();
  return (
    <>
      {' '}
      <section
        id="write-view"
        className="workspace"
        aria-labelledby="write-heading"
        hidden={screen !== 'write'}
      >
        <aside className="tools editor-tools" aria-label="この文の道具">
          <h1 id="write-heading" className="sr-only">
            書く
          </h1>
          <div id="deleted-editor" hidden>
            <p className="page-status" id="deleted-editor-status" role="status"></p>
            <div className="action-group">
              <button id="copy-deleted" onClick={commands['copy-deleted']} type="button">
                書きかけを写す
              </button>
              <button id="close-deleted" onClick={commands['close-deleted']} type="button">
                控へを閉づ
              </button>
            </div>
          </div>
          <div id="editor-options">
            <div className="action-group" role="group" aria-label="人に示す前の確かめ">
              <button id="preview-open" onClick={commands['preview-open']} type="button">
                見返す
              </button>
              <button id="preview-close" onClick={commands['preview-close']} type="button" hidden>
                筆に戻る
              </button>
              <button
                id="assessment-open"
                onClick={commands['assessment-open']}
                type="button"
                title="文より今のことばと仕組みの文を除き、Jevにて確かむ"
              >
                古きことばを確かむ
              </button>
            </div>
          </div>
          <button
            id="tag-open"
            onClick={commands['tag-open']}
            type="button"
            aria-controls="tag-window"
            aria-haspopup="dialog"
          >
            公開札
          </button>

          <div id="document-info">
            <button type="button" id="draft-info">
              文のこと
            </button>
            <button type="button" id="cover-open" hidden>
              絵を添ふ
            </button>
            <input type="file" id="cover-file" hidden accept="image/jpeg,image/png,image/webp" />
            <button type="button" id="cover-clear" hidden>
              絵を取りやむ
            </button>
            <a id="public-version" className="vertical" hidden>
              掲げし文を読む
            </a>
            <button id="edit-delete" onClick={commands['edit-delete']} type="button">
              文を消す
            </button>
          </div>
          <p id="save-status" className="page-status" role="status" aria-live="polite"></p>
          <div id="check-status" hidden>
            <span id="check-message" role="status" aria-atomic="true"></span>
            <span id="check-actions"></span>
          </div>
        </aside>
        <div className="writing-surface">
          <div className="format-band" id="format-band">
            <div className="format-dock">
              <div id="format-tools" className="paper" role="group" aria-label="文を書く道具">
                <div
                  id="post-actions"
                  className="action-group"
                  role="group"
                  aria-label="文を留むるわざ"
                >
                  <a id="write-back" className="vertical" href="#write">
                    文の管理へ
                  </a>
                  <button
                    id="publish"
                    onClick={commands['publish']}
                    className="primary"
                    type="button"
                  >
                    文を掲ぐ
                  </button>
                  <button id="save" onClick={commands['save']} type="button">
                    下書きを留む
                  </button>
                </div>
                <div id="format-strip">
                  <div className="sheet-modes">
                    <button
                      id="focus-mode"
                      onClick={commands['focus-mode']}
                      type="button"
                      aria-pressed="false"
                    >
                      筆に集中す
                    </button>
                    <button
                      id="parallel-mode"
                      onClick={commands['parallel-mode']}
                      type="button"
                      aria-pressed="false"
                    >
                      並べて見る
                    </button>
                  </div>
                  <div id="format-note" role="status"></div>
                  <fieldset id="format-toolbar" aria-label="本文の道具">
                    <button type="button" onClick={commands.format} data-format="poem">
                      歌を添ふ
                    </button>
                    <button type="button" onClick={commands.format} data-format="modern">
                      今の語を囲む
                    </button>

                    <div id="format-inline" role="group" aria-label="選びし文字">
                      <button type="button" onClick={commands.format} data-format="strong">
                        太くす
                      </button>
                      <button type="button" onClick={commands.format} data-format="emphasis">
                        かたぶく
                      </button>
                      <button type="button" onClick={commands.format} data-format="code">
                        仕組みを囲む
                      </button>
                    </div>
                    <div id="format-lines" role="group" aria-label="行ごとに">
                      <button type="button" onClick={commands.format} data-format="heading">
                        見出し
                      </button>
                      <button type="button" onClick={commands.format} data-format="quote">
                        文を引く
                      </button>
                      <button type="button" onClick={commands.format} data-format="list">
                        箇条に記す
                      </button>
                    </div>
                  </fieldset>
                  <div id="history-tools">
                    <button type="button" id="undo" onClick={commands['undo']}>
                      もとに返す
                    </button>
                    <button type="button" id="redo" onClick={commands['redo']}>
                      やり直す
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
          <dialog id="tag-window" className="paper" aria-label="公開札">
            <form id="tag-form" onSubmit={commands['tag-form']}>
              <textarea
                id="tag-input"
                aria-label="札の名"
                aria-describedby="tag-error"
                rows={1}
              ></textarea>
              <button id="tag-add" type="submit" className="primary">
                札を添ふ
              </button>
              <TagItems />
              <button type="button" id="tag-close" onClick={commands['tag-close']}>
                閉づ
              </button>
              <p id="tag-error" role="alert" hidden></p>
            </form>
          </dialog>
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
              <PreviewBody />
            </article>
            <p id="empty-preview" className="help" hidden>
              文をしるさば、ここに見ゆ。
            </p>
            <PreviewIssues />
          </section>
        </div>
      </section>
    </>
  );
}
