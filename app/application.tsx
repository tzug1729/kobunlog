'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { mountApplication } from '../shared/application';
import type { CatalogueState } from './catalogue';

type CategoryDraft = { id: string; title: string };
type Commands = Partial<
  Record<
    | 'bookmark'
    | 'share'
    | 'bookmarks'
    | 'clear-filter'
    | 'find-form'
    | 'tag-open'
    | 'tag-close'
    | 'tag-form'
    | 'focus-mode'
    | 'parallel-mode'
    | 'auth-forgot'
    | 'stay'
    | 'discard-edit'
    | 'format'
    | 'auth-back'
    | 'auth-mode-login'
    | 'auth-mode-signup'
    | 'password-toggle'
    | 'auth-refresh'
    | 'auth-close'
    | 'auth-form'
    | 'account-cancel'
    | 'account-close'
    | 'account-refresh'
    | 'account-rename'
    | 'account-email-save'
    | 'account-password-action'
    | 'account-password-toggle'
    | 'delete-cancel'
    | 'delete-confirm'
    | 'new-draft'
    | 'copy-deleted'
    | 'close-deleted'
    | 'edit-delete'
    | 'undo'
    | 'redo'
    | 'save'
    | 'preview-open'
    | 'preview-close'
    | 'assessment-open'
    | 'publish'
    | 'posts-refresh'
    | 'auth-open'
    | 'auth-logout'
    | 'cloud-refresh'
    | 'reaction-refresh',
    (event: React.SyntheticEvent) => void
  >
>;
const CommandContext = createContext<Commands>({});
export function useCommands() {
  return useContext(CommandContext);
}

type Screen = 'list' | 'read' | 'drafts' | 'write' | 'categories' | 'account';
const ScreenContext = createContext<Screen>('list');
export function useScreen() {
  return useContext(ScreenContext);
}

type State = {
  categories: {
    rows: {
      id: string;
      name: string;
      count: string;
      drafts: CategoryDraft[];
    }[];
  } | null;
  choices: { drafts: CategoryDraft[]; selected: Set<string> } | null;
  preview: string;
  issues: { reason: string; fix: () => void }[];
  guide: { pages: string[][]; unlimited: boolean } | null;
  catalogue: CatalogueState | null;
  notice: { message: string; dialog: Element | null } | null;
  article: {
    post: {
      coverImageKey?: string;
      id: string;
      title: string;
      body: string;
      author_name: string;
      tags?: string[];
    };
    dates: string;
    select: (tag: string) => void;
  } | null;
  tags: { values: string[]; remove: (tag: string) => void } | null;
  reactions: {
    items: { id: string; image: string; label: string; count: string; selected: boolean }[];
    busy: boolean;
    loaded: boolean;
    toggle: (id: string) => void;
  } | null;
  drafts: {
    id: string;
    title: string;
    body: string;
    details: string;
    published: boolean;
    local: boolean;
    identity: string;
    remove: ((button: HTMLButtonElement) => void) | null;
  }[];
};
export type View = { screen: (screen: Screen) => void; commands: (commands: Commands) => void } & {
  [K in keyof State]: (value: State[K]) => void;
};
const Context = createContext<(State & { dismiss: () => void }) | null>(null);

export function useApplication() {
  const state = useContext(Context);
  if (!state) throw new Error('Application provider missing');
  return state;
}

export default function Application({
  children,
  initialScreen = 'list',
}: {
  children: ReactNode;
  initialScreen?: Screen;
}) {
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [commands, setCommands] = useState<Commands>({});
  const [categories, setCategories] = useState<State['categories']>(null);
  const [choices, setChoices] = useState<State['choices']>(null);
  const [preview, setPreview] = useState('');
  const [issues, setIssues] = useState<State['issues']>([]);
  const [guide, setGuide] = useState<State['guide']>(null);
  const [catalogue, setCatalogue] = useState<State['catalogue']>(null);
  const [notice, setNotice] = useState<State['notice']>(null);
  const [article, setArticle] = useState<State['article']>(null);
  const [drafts, setDrafts] = useState<State['drafts']>([]);
  const [tags, setTags] = useState<State['tags']>(null);
  const [reactions, setReactions] = useState<State['reactions']>(null);
  const dismiss = useCallback(() => setNotice(null), []);
  useEffect(() => {
    // Let Strict Mode finish its setup/cleanup probe before restoring a session.
    let active = true;
    let dispose: (() => void) | undefined;
    queueMicrotask(() => {
      if (!active) return;
      dispose = mountApplication({
        commands: setCommands,
        // Restore the native selection only after the target textarea becomes visible.
        screen: (value) => flushSync(() => setScreen(value)),
        categories: setCategories,
        // The native form snapshot and parallel scroll read the committed DOM immediately.
        choices: (value) => flushSync(() => setChoices(value)),
        preview: (value) => flushSync(() => setPreview(value)),
        issues: setIssues,
        guide: setGuide,
        catalogue: setCatalogue,
        notice: setNotice,
        article: setArticle,
        drafts: setDrafts,
        tags: setTags,
        reactions: setReactions,
      });
    });
    return () => {
      active = false;
      dispose?.();
    };
  }, []);
  return (
    <Context.Provider
      value={{
        categories,
        choices,
        preview,
        issues,
        guide,
        catalogue,
        notice,
        article,
        drafts,
        tags,
        reactions,
        dismiss,
      }}
    >
      <CommandContext.Provider value={commands}>
        <ScreenContext.Provider value={screen}>{children}</ScreenContext.Provider>
      </CommandContext.Provider>
    </Context.Provider>
  );
}
