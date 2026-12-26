import Reading from './reading';
import Drafts from './drafts';
import Editor from './editor';
import Categories from './categories';
import DraftDialogs from './draft-dialogs';
import Account from './account';
import ReadingDialogs from './reading-dialogs';
import Discovery from './discovery';
import Masthead from './masthead';
import Notice from './notice';
import Application from './application';
export default function Blog({
  initialScreen,
}: {
  initialScreen: 'list' | 'drafts' | 'categories';
}) {
  return (
    <Application initialScreen={initialScreen}>
      <Masthead />{' '}
      <main id="main" tabIndex={-1}>
        <p id="offline-notice" className="vertical" role="status" hidden>
          今はつながらず。文を留め掲ぐるには、つなぎ直すべし。
        </p>
        <p id="navigation-status" className="vertical" role="status" hidden></p>
        <Reading />
        <Drafts />
        <Editor />
        <Categories />{' '}
        <noscript>この巻を開くわざ、今は動かず。器の仕組みを改めて、また開くべし。</noscript>
      </main>
      <DraftDialogs />
      <Account />
      <ReadingDialogs />
      <Discovery />
      <Notice />{' '}
      <footer>
        <span>古文録</span>
        <span>作り手・つぐ</span>
        <span>この巻は、つぐのものなり。</span>
      </footer>
    </Application>
  );
}
