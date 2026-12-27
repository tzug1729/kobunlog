'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useApplication } from './application';
import { Prose } from './prose';

export function Article() {
  const { article } = useApplication();
  const post = article?.post;
  return (
    <>
      <div className="read-title">
        <h1 id="read-heading" className="vertical">
          {post?.title}
        </h1>
        <a id="read-author" className="author vertical" href={post && '#author-' + post.id}>
          {post?.author_name || '名なし'}
        </a>
        <p id="read-dates" className="article-dates vertical">
          {article?.dates}
        </p>
        <div id="read-tags" className="tag-list" hidden={!post?.tags?.length}>
          {post?.tags?.map((tag) => (
            <button key={tag} aria-label={tag + 'の文を探す'} onClick={() => article?.select(tag)}>
              {tag}
            </button>
          ))}
        </div>
      </div>
      {post?.coverImageKey && (
        <Image
          unoptimized
          src={'/api/cover?key=' + encodeURIComponent(post.coverImageKey)}
          width={360}
          height={480}
          className="article-cover"
          alt={post.title + 'の挿絵'}
        />
      )}
      <div id="read-body" className="prose">
        {post && <Prose source={post.body} />}
      </div>
    </>
  );
}

export function TagItems() {
  const { tags } = useApplication();
  const list = useRef<HTMLDivElement>(null);
  const count = tags?.values.length ?? 0;
  const previous = useRef(0);
  useLayoutEffect(() => {
    const el = list.current;
    if (el && previous.current > 0 && count > previous.current) el.scrollLeft = -el.scrollWidth;
    previous.current = count;
  }, [count]);
  return (
    <div ref={list} id="tag-items" role="group" aria-label="公開札">
      {tags?.values.map((tag) => (
        <button
          key={tag}
          type="button"
          title={tag + 'を外す'}
          aria-label={tag + 'を外す'}
          onClick={() => tags.remove(tag)}
        >
          {tag} ×
        </button>
      ))}
    </div>
  );
}

function ReactionImage({ image, label }: { image: string; label: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span>{label}</span>
  ) : (
    <Image unoptimized src={image} width={44} height={44} alt="" onError={() => setFailed(true)} />
  );
}

export function ReactionButtons() {
  const { reactions } = useApplication();
  return (
    <div id="reaction-buttons" role="group" aria-label="反応を選ぶ。再び押して取り消す">
      {reactions?.items.map((item) => (
        <button
          key={item.id}
          type="button"
          data-reaction-id={item.id}
          title={item.label}
          aria-label={item.label + ' ' + (reactions.loaded ? item.count : '数を読み取り得ず')}
          data-long-count={item.count.length > 2 ? '' : undefined}
          aria-pressed={item.selected}
          aria-busy={reactions.busy}
          aria-disabled={reactions.busy || !reactions.loaded}
          onClick={() => reactions.toggle(item.id)}
        >
          <ReactionImage image={item.image} label={item.label} />
          <span>{item.count}</span>
        </button>
      ))}
    </div>
  );
}

export function PreviewBody() {
  const { preview } = useApplication();
  return (
    <div id="preview-body" className="prose">
      <Prose source={preview} />
    </div>
  );
}
export function PreviewIssues() {
  const { issues } = useApplication();
  return (
    <div id="issues" role="group" aria-label="書きざまの疑ひ">
      {issues.map(({ reason, fix }, i) => (
        <div key={i} className="issue">
          <p id={'preview-issue-' + i}>{reason}</p>
          <button type="button" aria-describedby={'preview-issue-' + i} onClick={fix}>
            このところを直す
          </button>
        </div>
      ))}
    </div>
  );
}
