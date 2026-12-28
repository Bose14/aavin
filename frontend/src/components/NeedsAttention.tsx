/** Health alerts of all dairies, grouped by problem so one issue is one row however many dairies have it. */
type Level = 'high' | 'warn' | 'info';
interface Item { id: string; name: string; alerts: Array<{ level: Level; text: string }> }

/** Alerts that differ only by a number or a reason share a title; the rest is shown beside the dairy. */
const SHAPES: Array<[RegExp, string]> = [
  [/^(\d+ of \d+) plant agents offline$/, 'Plant agent offline'],
  [/^No portal milk for (.+)$/, 'No portal milk'],
  [/^No entries for (.+)$/, 'No entries'],
  [/^(\d+) tanker load\(s\) without QC for over 2 days$/, 'Tanker loads waiting for QC over 2 days'],
  [/^Paused(?:: (.+))?$/, 'Paused'],
];
const ORDER: Level[] = ['high', 'warn', 'info'];

function groups<T extends Item>(items: T[]) {
  const out = new Map<string, { title: string; level: Level; dairies: Array<{ item: T; detail?: string }> }>();
  for (const item of items) {
    for (const a of item.alerts) {
      const shape = SHAPES.find(([re]) => re.test(a.text));
      const title = shape?.[1] ?? a.text;
      const group = out.get(title) ?? { title, level: a.level, dairies: [] };
      group.dairies.push({ item, detail: shape?.[0].exec(a.text)?.[1] });
      out.set(title, group);
    }
  }
  return [...out.values()].sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
}

export default function NeedsAttention<T extends Item>({ items, onSelect }: { items: T[]; onSelect: (item: T) => void }) {
  const list = groups(items);
  if (!list.length) return null;
  const affected = items.filter((i) => i.alerts.length).length;
  return (
    <section className="card attention">
      <header className="attention-head">
        <strong>Needs attention</strong>
        <span>{affected} of {items.length} dairies · select a dairy for details</span>
      </header>
      {list.map((g) => (
        <div key={g.title} className={`attention-row ${g.level}`}>
          <div className="attention-issue">
            <span className="attention-icon" aria-label={g.level === 'high' ? 'Critical' : g.level === 'warn' ? 'Warning' : 'Note'}>{g.level === 'info' ? 'i' : '!'}</span>
            <span>{g.title}</span>
            <span className="attention-count">{g.dairies.length}</span>
          </div>
          <div className="attention-chips">
            {g.dairies.map(({ item, detail }) => (
              <button key={item.id} type="button" className="attention-chip" onClick={() => onSelect(item)}>
                {item.name}{detail && <small>{detail}</small>}
              </button>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
