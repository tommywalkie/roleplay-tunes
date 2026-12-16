import { useRef, type ReactNode } from 'react';

import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Minimal markdown for agent replies: bold, italic, inline code, bullet/numbered lists, tables
 * and paragraphs, with line breaks kept. No dependency: a small line-based renderer.
 */

/** Splits a `| a | b |` row into cells. */
function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

/** A table block: header row, `|---|` separator, then body rows. */
function isTableRow(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}
function isSeparator(line: string): boolean {
  return /^\s*\|[\s:|-]+\|\s*$/.test(line) && line.includes('-');
}

/** A markdown table in a horizontally scrollable box, with edge buttons to scroll it. */
function TableBlock({ head, rest, k }: { head: string[]; rest: string[][]; k: string }) {
  const scroller = useRef<HTMLDivElement>(null);
  const scrollBy = (dir: number) => scroller.current?.scrollBy({ left: dir * 240, behavior: 'smooth' });
  return (
    <div key={k} className="relative py-4">
      <button
        type="button"
        aria-label="Scroll table left"
        onClick={() => scrollBy(-1)}
        className="absolute top-1/2 left-1 z-10 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-raised text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] transition-colors hover:bg-raised-hover"
      >
        <ChevronLeft className="size-4" />
      </button>
      <div ref={scroller} className="overflow-x-auto scroll-smooth">
        <table className="w-auto border border-line-strong text-[14px] leading-6">
          <thead>
            <tr className="bg-deep">
              {head.map((c, i) => (
                <th
                  key={i}
                  className={`whitespace-nowrap border border-line py-2 text-left font-medium text-ink ${
                    i === 0 ? 'pl-10 pr-3' : i === head.length - 1 ? 'pl-3 pr-10' : 'px-3'
                  }`}
                >
                  {inline(c, `${k}-th${i}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rest.map((row, r) => (
              <tr key={r} className={r % 2 === 1 ? 'bg-deep/60' : undefined}>
                {row.map((c, i) => (
                  <td
                    key={i}
                    className={`whitespace-nowrap border border-line py-2 align-top text-ink-2 ${
                      i === 0 ? 'pl-10 pr-3' : i === row.length - 1 ? 'pl-3 pr-10' : 'px-3'
                    }`}
                  >
                    {inline(c, `${k}-td${r}-${i}`)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        type="button"
        aria-label="Scroll table right"
        onClick={() => scrollBy(1)}
        className="absolute top-1/2 right-1 z-10 flex size-7 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-line-strong bg-raised text-ink shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] transition-colors hover:bg-raised-hover"
      >
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

function inline(text: string, keyBase: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const re = /(\*\*([^*]+)\*\*|\*([^*]+)\*|`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[2]) parts.push(<strong key={`${keyBase}-b${i++}`}>{m[2]}</strong>);
    else if (m[3]) parts.push(<em key={`${keyBase}-i${i++}`}>{m[3]}</em>);
    else if (m[4]) parts.push(<code key={`${keyBase}-c${i++}`} className="rounded bg-raised px-1 font-mono text-[13px] text-lamp">{m[4]}</code>);
    else if (m[6]) parts.push(
      <a key={`${keyBase}-a${i++}`} href={m[6]} target="_blank" rel="noopener noreferrer" className="text-lamp underline underline-offset-2 hover:text-ink">
        {m[5]}
      </a>,
    );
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
    if (isTableRow(line)) {
      let j = i;
      while (j < lines.length && isTableRow(lines[j])) j++;
      const tableLines = lines.slice(i, j);
      const body = tableLines.filter((l) => !isSeparator(l)).map(cells);
      if (body.length >= 1) {
        const [head, ...rest] = body;
        blocks.push(<TableBlock key={`t-${i}`} k={`t-${i}`} head={head} rest={rest} />);
        // Skip the consumed table lines.
        for (let k = i; k < j; k++) lines[k] = '';
      }
      return;
    }
    blocks.push(
      <p key={`p-${i}`} className="whitespace-pre-wrap">
        {inline(line, `p${i}`)}
      </p>,
    );
  });
  flushList();
  return <>{blocks}</>;
}
