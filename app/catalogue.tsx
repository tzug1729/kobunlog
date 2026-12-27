'use client';
import Image from 'next/image';
import { useApplication } from './application';

type Entry = {
  id: string;
  title: string;
  author: string;
  date: string;
  tags: string[];
  reactions: { image: string; label: string; count: string }[];
};
export type CatalogueState = {
  posts: Entry[];
  tags: string[];
  active: string;
  select: (tag: string) => void;
  more: (() => void) | null;
};

export default function Catalogue() {
  const { catalogue: data } = useApplication();
  return (
    <>
      <div id="shelf-tags" className="shelf-tags">
        {['', ...(data?.tags ?? [])].map((tag) => (
          <button
            key={tag}
            aria-pressed={tag === (data?.active ?? '')}
            onClick={() => data?.select(tag)}
          >
            {tag || 'すべて'}
          </button>
        ))}
      </div>
      <div className="list-paper paper">
        <p id="empty-posts" className="list-state" hidden>
          掲げし文、いまだなし。
        </p>
        <div
          id="articles"
          role="region"
          tabIndex={0}
          aria-labelledby="list-heading"
          aria-describedby="list-help"
        >
          {data?.posts.map((post) => (
            <article key={post.id} className="article-row">
              {!!post.tags?.length && (
                <div className="tag-list" role="group" aria-label={post.title + 'の公開札'}>
                  {post.tags.map((tag) => (
                    <button
                      type="button"
                      key={tag}
                      aria-label={tag + 'の文を探す'}
                      onClick={() => data?.select(tag)}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
              <a className="article-link" href={'#read-' + post.id}>
                <div className="article-title">
                  {post.reactions.length > 0 && (
                    <div className="reaction-counts">
                      {post.reactions.map((item) => (
                        <span key={item.image}>
                          <Image
                            unoptimized
                            width={28}
                            height={28}
                            src={item.image}
                            alt={item.label}
                          />
                          {item.count}
                        </span>
                      ))}
                    </div>
                  )}
                  <h2 className="vertical">{post.title}</h2>
                  <p className="author vertical">{post.author}</p>
                  <p className="article-dates vertical">{post.date}</p>
                </div>
                <span className="vertical read-more">続きを読む</span>
              </a>
            </article>
          ))}
          {data?.more && <button onClick={data.more}>次の文へ</button>}
        </div>
      </div>
    </>
  );
}
