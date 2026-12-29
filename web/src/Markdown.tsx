import type { ReactNode } from 'react';

/** Renders the small Markdown subset the assistant uses. Builds React nodes, so no HTML is ever injected. */
function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) =>
    part.startsWith('**') && part.length > 4 ? <b key={i}>{part.slice(2, -2)}</b> : part.startsWith('`') && part.length > 2 ? <code key={i}>{part.slice(1, -1)}</code> : part);
}
const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());

export function Markdown({ children }: { children: string }) {
  const lines = children.split('\n');
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    const take = (test: RegExp) => { const from = i; while (i < lines.length && test.test(lines[i])) i++; return lines.slice(from, i); };
    if (!line.trim()) { i++; continue; }
    if (/^\s*\|/.test(line) && /^\s*\|?[\s:|-]+\|/.test(lines[i + 1] ?? '')) {
      const [head, , ...body] = take(/^\s*\|/);
      out.push(<div key={i} className="table-wrap"><table><thead><tr>{cells(head).map((c, k) => <th key={k}>{inline(c)}</th>)}</tr></thead>
        <tbody>{body.map((r, k) => <tr key={k}>{cells(r).map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody></table></div>);
    } else if (/^\s*[-*•]\s/.test(line)) {
      out.push(<ul key={i}>{take(/^\s*[-*•]\s/).map((l, k) => <li key={k}>{inline(l.replace(/^\s*[-*•]\s/, ''))}</li>)}</ul>);
    } else if (/^\s*\d+[.)]\s/.test(line)) {
      out.push(<ol key={i} start={parseInt(line)}>{take(/^\s*\d+[.)]\s/).map((l, k) => <li key={k}>{inline(l.replace(/^\s*\d+[.)]\s/, ''))}</li>)}</ol>);
    } else if (/^#+\s/.test(line)) { out.push(<p key={i}><b>{inline(line.replace(/^#+\s/, ''))}</b></p>); i++; }
    else { out.push(<p key={i}>{inline(line)}</p>); i++; }
  }
  return <>{out}</>;
}
