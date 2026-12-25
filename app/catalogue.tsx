'use client';
import Image from 'next/image';
import { useEffect, useState } from 'react';

type Entry = {
  id: string;
  title: string;
  author: string;
  date: string;
  reactions: { image: string; label: string; count: string }[];
};
type CatalogueState = {
  posts: Entry[];
  tags: string[];
  active: string;
  select: (tag: string) => void;
  more: (() => void) | null;
};

export default function Catalogue() {
  const [data, setData] = useState<CatalogueState>();
  useEffect(() => {
    function receive(event: Event) {
      setData((event as CustomEvent<CatalogueState>).detail);
    }
    window.addEventListener('kobunlog:posts', receive);
    window.dispatchEvent(new Event('kobunlog:list-ready'));
    return () => window.removeEventListener('kobunlog:posts', receive);
  }, []);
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
          data-react-list=""
          role="region"
          tabIndex={0}
          aria-labelledby="list-heading"
          aria-describedby="list-help"
        >
          {data?.posts.map((post) => (
            <article key={post.id} className="article-row">
              <a className="article-link" href={'#read-' + post.id}>
                <div className="article-title">
                  <h2 className="vertical">{post.title}</h2>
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
                  <p className="author vertical">{post.author}</p>
                  <p className="article-dates vertical">{post.date}</p>
                </div>
                <div className="read-tail">
                  <span className="vertical read-more">続きを読む</span>
                </div>
              </a>
            </article>
          ))}
          {data?.more && <button onClick={data.more}>次の文へ</button>}
        </div>
      </div>
    </>
  );
}
