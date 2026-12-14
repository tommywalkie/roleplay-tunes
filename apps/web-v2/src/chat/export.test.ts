import { expect, it } from 'vitest';
import { thoughtMarkdown, threadMarkdown } from './export';

it('fences only complete JSON in prose, ignoring delimiters inside escaped strings', () => {
  const nested = JSON.stringify({ items: [{ name: 'Rain "}]" \\ night' }] });
  const prose = `Check ${nested} then [1,2] but leave {bad: true} alone.`;
  const markdown = thoughtMarkdown(prose);
  expect(markdown.match(/```json\n[\s\S]*?\n```/g)).toEqual([
    '```json\n' + nested + '\n```',
    '```json\n[1,2]\n```',
  ]);
  expect(markdown).toContain('but leave {bad: true} alone.');
  expect(thoughtMarkdown('Incomplete {"items":[1]')).toBe('Incomplete {"items":[1]');
});

it('exports tool input as JSON and malformed output as plain text', () => {
  const input = '{"name":"Rain"}';
  const output = '{"error":}';
  const markdown = threadMarkdown(
    [
      {
        provider: 'mistral',
        model: 'small',
        question: 'Save this',
        busy: false,
        steps: [{ kind: 'tool', id: 'save', name: 'savePlayer', input, output }],
      },
    ],
    [],
  );
  expect(markdown).toContain('Arguments\n\n```json\n' + input + '\n```');
  expect(markdown).toContain('Result\n\n```text\n' + output + '\n```');
});
