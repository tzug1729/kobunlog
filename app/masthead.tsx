'use client';
import { useCommands } from './application';
export default function Masthead() {
  const commands = useCommands();
  return (
    <>
      <a className="skip" href="#main">
        文へ
      </a>
      <header className="site-header">
        <a className="wordmark vertical" href="#list">
          古文録
        </a>
        <nav aria-label="道しるべ">
          <a className="vertical" href="#list" data-nav="read">
            読む
          </a>
          <a className="vertical" href="#write" data-nav="write">
            書く
          </a>
          <a id="drafts-back" className="vertical nav-subtle" href="#write" hidden>
            文どもへ
          </a>
        </nav>
        <button id="auth-open" onClick={commands['auth-open']} type="button" aria-haspopup="dialog">
          入り口
        </button>
        <details id="account-menu" hidden>
          <summary id="account-open" className="vertical">
            わが名
          </summary>
          <div className="paper">
            <a className="vertical" href="#write">
              文の管理
            </a>
            <a className="vertical" href="#account">
              名の定め
            </a>
            <button id="auth-logout" onClick={commands['auth-logout']} type="button">
              出づ
            </button>
          </div>
        </details>
        <details id="header-tools">
          <summary className="vertical" aria-label="その他">
            …
          </summary>
          <div className="paper">
            <button id="posts-refresh" onClick={commands['posts-refresh']} type="button">
              読み直す
            </button>
            <button id="cloud-refresh" onClick={commands['cloud-refresh']} type="button" hidden>
              読み直す
            </button>
            <button id="install-app" type="button" hidden>
              端末に加ふ
            </button>
            <button className="guide-open" type="button" aria-haspopup="dialog">
              手引き
            </button>
          </div>
        </details>
      </header>
    </>
  );
}
