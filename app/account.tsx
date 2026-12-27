'use client';
import { useCommands } from './application';
export default function Account() {
  const commands = useCommands();
  return (
    <>
      {' '}
      <dialog id="auth-window" className="paper" aria-labelledby="auth-heading">
        <div className="dialog-main">
          <header className="dialog-header">
            <h2 id="auth-heading" className="vertical">
              入り口
            </h2>
            <button id="auth-close" onClick={commands['auth-close']} type="button">
              閉づ
            </button>
            <button id="auth-refresh" onClick={commands['auth-refresh']} type="button">
              読み直す
            </button>
          </header>
          <form id="auth-form" onSubmit={commands['auth-form']} className="auth-form" noValidate>
            <div className="account-columns">
              <div id="auth-name-column" className="credential-column" hidden>
                <div className="credential-heading">
                  <label htmlFor="auth-name">名</label>
                </div>
                <div className="credential-input">
                  <input
                    id="auth-name"
                    type="text"
                    className="japanese-vertical"
                    autoComplete="nickname"
                    maxLength={60}
                    spellCheck="false"
                    aria-describedby="username-help"
                  />
                </div>
              </div>
              <div className="credential-column">
                <div className="credential-heading">
                  <label htmlFor="auth-email">便りの宛て</label>
                </div>
                <div className="credential-input">
                  <input
                    id="auth-email"
                    type="text"
                    className="latin-vertical"
                    autoComplete="email"
                    inputMode="email"
                    maxLength={254}
                    spellCheck="false"
                    autoCapitalize="none"
                    aria-describedby="email-help"
                  />
                </div>
              </div>
              <div className="credential-column">
                <div className="credential-heading">
                  <label htmlFor="auth-password">合ひことば</label>
                  <button
                    id="password-toggle"
                    onClick={commands['password-toggle']}
                    type="button"
                    aria-controls="auth-password"
                    aria-pressed="false"
                  >
                    見る
                  </button>
                </div>
                <div className="credential-input">
                  <input
                    id="auth-password"
                    className="latin-vertical"
                    type="password"
                    autoComplete="current-password"
                    maxLength={256}
                    aria-describedby="password-help"
                  />
                </div>
              </div>
            </div>
            <div className="auth-footer">
              <div id="auth-help" className="sr-only">
                <p id="username-help" className="vertical" hidden>
                  名は日本のことばにて、一つより三十まで。同じ名もよし。
                </p>
                <p id="email-help" className="vertical">
                  宛てには半角の英字・数字と @ . + などのしるしを用ゐるべし。
                </p>
                <p id="password-help" className="vertical">
                  合ひことばは半角の英字・数字のみ。八つ以上とし、よその国の字と数を交ふべし。
                </p>
              </div>
              <ul id="password-rules" aria-label="合ひことばの定め" hidden>
                <li>
                  <label>
                    <input id="password-length" type="checkbox" disabled />
                    八つ以上
                  </label>
                </li>
                <li>
                  <label>
                    <input id="password-letter" type="checkbox" disabled />
                    英字あり
                  </label>
                </li>
                <li>
                  <label>
                    <input id="password-number" type="checkbox" disabled />
                    数あり
                  </label>
                </li>
                <li>
                  <label>
                    <input id="password-characters" type="checkbox" disabled />
                    ほかを交へず
                  </label>
                </li>
              </ul>
              <div className="auth-actions">
                <button id="auth-submit" className="primary" type="submit">
                  入る
                </button>
                <button id="auth-back" onClick={commands['auth-back']} type="button" hidden>
                  入り口へ
                </button>
              </div>
              <div className="auth-modes" role="group" aria-label="入り方">
                <button
                  id="auth-mode-login"
                  onClick={commands['auth-mode-login']}
                  type="button"
                  hidden
                >
                  入り口へ
                </button>
                <button id="auth-forgot" onClick={commands['auth-forgot']} type="button">
                  合ひことばを忘れしとき
                </button>
                <button id="auth-mode-signup" onClick={commands['auth-mode-signup']} type="button">
                  初めて名を記す
                </button>
              </div>
            </div>
          </form>
        </div>
        <aside className="dialog-status" aria-label="知らせ">
          <p id="auth-status" className="vertical" role="status"></p>
        </aside>
      </dialog>
      <section id="account-window" className="paper" aria-labelledby="account-heading" hidden>
        <header>
          <h1 id="account-heading" className="vertical" tabIndex={-1}>
            名の定め
          </h1>
          <button id="account-close" onClick={commands['account-close']} type="button">
            戻る
          </button>
        </header>
        <div id="account-options">
          <button data-setting="name">
            名　<span id="account-current-name"></span>
          </button>
          <button data-setting="email">
            便りの宛て　<span id="account-current-email"></span>
          </button>
          <button data-setting="password">合ひことばを改む</button>
          <a className="vertical" href="#categories">
            下書きの分類
          </a>
        </div>
        <button id="account-refresh" onClick={commands['account-refresh']} hidden>
          読み直す
        </button>
        <div id="account-editor" hidden>
          <div data-field="name" className="credential-column" hidden>
            <div className="credential-heading">
              <label htmlFor="account-name">名</label>
              <button id="account-rename" onClick={commands['account-rename']} type="button">
                改む
              </button>
            </div>
            <div className="credential-input">
              <input
                id="account-name"
                type="text"
                className="japanese-vertical"
                autoComplete="nickname"
                maxLength={60}
                spellCheck="false"
              />
            </div>
          </div>
          <div data-field="email" className="credential-column" hidden>
            <div className="credential-heading">
              <label htmlFor="account-email">便りの宛て</label>
              <button
                id="account-email-save"
                onClick={commands['account-email-save']}
                type="button"
              >
                改む
              </button>
            </div>
            <div className="credential-input">
              <input
                id="account-email"
                type="text"
                className="latin-vertical"
                autoComplete="email"
                inputMode="email"
                maxLength={254}
                spellCheck="false"
                autoCapitalize="none"
              />
            </div>
          </div>
          <div data-field="password" className="credential-column" hidden>
            <div className="credential-heading">
              <label id="account-password-label" htmlFor="account-password">
                合ひことば
              </label>
              <button
                id="account-password-action"
                onClick={commands['account-password-action']}
                type="button"
              >
                便りを送る
              </button>
            </div>
            <p id="account-instructions" className="vertical">
              確かめの便りを送り、同じブラウザーにて道しるべを開き、新たなる合ひことばを定む。
            </p>
            <div className="credential-input" hidden>
              <input
                id="account-password"
                className="latin-vertical"
                type="password"
                autoComplete="new-password"
                aria-describedby="account-status"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={256}
                readOnly
                disabled
                tabIndex={-1}
                placeholder="••••••••"
              />
            </div>
            <div className="credential-foot">
              <button
                id="account-password-toggle"
                aria-controls="account-password"
                aria-pressed="false"
                onClick={commands['account-password-toggle']}
                type="button"
                hidden
              >
                見る
              </button>
            </div>
          </div>
          <button id="account-cancel" onClick={commands['account-cancel']}>
            取りやむ
          </button>
        </div>
        <p id="account-status" className="vertical" role="status"></p>
      </section>
    </>
  );
}
