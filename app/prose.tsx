import { createElement, memo, type CSSProperties, type ReactNode } from 'react';
import { parseContent, excerptContent } from '../shared/content';

type Block = {
  start?: number;
  end?: number;
  kind: string;
  text?: string;
  level?: number;
  indent?: number;
  children?: Block[];
};
const elements: Record<string, string> = {
  paragraph: 'p',
  quote: 'blockquote',
  item: 'li',
  strong: 'strong',
  em: 'em',
  code: 'code',
  pre: 'pre',
  blank: 'br',
  poem: 'div',
  verse: 'p',
};

function render(block: Block, key: number): ReactNode {
  const { kind, children, text } = block;
  const tag = kind === 'heading' ? 'h' + ((block.level ?? 1) + 1) : (elements[kind] ?? 'span');
  const content = children?.map(render) ?? text;
  return createElement(
    tag,
    {
      key,
      'data-source-start': block.start,
      'data-source-end': block.end,
      className: kind === 'poem' || kind === 'verse' ? kind : undefined,
      style: kind === 'verse' ? ({ '--verse-indent': block.indent } as CSSProperties) : undefined,
      'aria-label': kind === 'modern' ? '今のことば：' + text : undefined,
    },
    kind === 'poem' ? <div className="poem-lines">{content}</div> : content,
  );
}

export const Prose = memo(function Prose({ source, limit }: { source: string; limit?: number }) {
  const blocks: Block[] = (limit ? excerptContent(source, limit) : parseContent(source)).blocks;
  const nodes: ReactNode[] = [];
  for (let i = 0; i < blocks.length;) {
    const start = i;
    if (blocks[i].kind !== 'item') {
      nodes.push(render(blocks[i++], start));
      continue;
    }
    while (blocks[i]?.kind === 'item') i++;
    nodes.push(<ul key={start}>{blocks.slice(start, i).map(render)}</ul>);
  }
  return nodes;
});
