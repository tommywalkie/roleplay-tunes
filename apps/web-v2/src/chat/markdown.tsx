import type { ReactNode } from 'react';

/**
 * Minimal markdown for agent replies: bold, italic, inline code, bullet/numbered lists and
 * paragraphs, with line breaks kept. No dependency: a small line-based renderer.
 */

function inline(text: string, keyBase: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[2]) parts.push(<strong key={`${keyBase}-b${i++}`}>{m[2]}</strong>);
    else if (m[3]) parts.push(<em key={`${keyBase}-i${i++}`}>{m[3]}</em>);
    else if (m[4]) parts.push(<code key={`${keyBase}-c${i++}`} className="rounded bg-raised px-1 font-mono text-[13px]">{m[4]}</code>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function Markdown({ text }: { text: string }) {
  const lines = text.split('\n');
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  let listKey = 0;
  const flushList = () => {
    if (list.length > 0) {
      blocks.push(
        <ul key={`ul-${listKey++}`} className="flex flex-col gap-1 pl-4 [list-style:disc]">
          {list.map((item, i) => (
            <li key={i}>{inline(item, `li${i}`)}</li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  lines.forEach((line, i) => {
    const bullet = line.match(/^\s*-\s+(.*)$/);
    if (bullet) {
      list.push(bullet[1]);
      return;
    }
    flushList();
    if (line.trim() === '') return;
    blocks.push(
      <p key={`p-${i}`} className="whitespace-pre-wrap">
        {inline(line, `p${i}`)}
      </p>,
    );
  });
  flushList();
  return <>{blocks}</>;
}
