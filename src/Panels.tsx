import { useCallback, useEffect, useState } from 'react';
import Correct from './Correct';

const FIELDS = [['tolerancePct', 'Price and amount tolerance (%)'], ['smallDiff', 'R4 small difference (₹)'], ['extraCapPct', 'Cap for R1 to R3 (%)']];
const post = (url: string, data: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(data) });
const inr = (n: unknown) => '₹' + Number(n || 0).toLocaleString('en-IN');

export default function Panels({ refresh, only }: { refresh: number; only: string }) {
  const [data, setData] = useState<any>(null);
  const [rules, setRules] = useState<any>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState('');
  const load = useCallback(async () => {
    const d = await (await fetch('/api/data')).json();
    setData(d); setRules(d.rules);
  }, []);
  useEffect(() => { load(); }, [load, refresh]);
  if (!data) return <p>Loading…</p>;
  const queue = data.ledger.filter((e: any) => ['REVIEW', 'NEEDS_INFO'].includes(e.decision) && !e.reviewed);
  const decide = async (id: string, approve: boolean) => { await post('/api/review', { id, approve, comment: notes[id] }); load(); };

  if (only === 'queue') return (<div className="dash panel">
    <div className="stats">
      {[['Waiting for reviewer', queue.length], ['Need missing details', queue.filter((e: any) => e.decision === 'NEEDS_INFO').length],
        ['Value on hold', inr(queue.reduce((s: number, e: any) => s + Number(e.inv.total || 0), 0))]]
        .map(([label, value]) => <div className="stat" key={label}><span>{label}</span><b>{value}</b></div>)}
    </div>
    <div className="heading"><h2>Waiting <small>{queue.length} invoices</small></h2></div>
    {!queue.length && <section><p>Nothing is waiting for review.</p></section>}
    {queue.map((e: any) => <section key={e.id}>
      <div className="heading"><b>{e.inv.vendor ?? 'Unknown vendor'} · {inr(e.inv.total)}</b><span className="tag">{e.decision}</span></div>
      <small>{e.file}</small>
      <ul>{e.reasons.map((r: string) => <li key={r}>{r}</li>)}</ul>
      <div className="review">
        <input aria-label="Comment" placeholder="Comment (required)" value={notes[e.id] ?? ''} onChange={ev => setNotes({ ...notes, [e.id]: ev.target.value })} />
        <button className="primary" disabled={!notes[e.id]?.trim()} onClick={() => decide(e.id, true)}>Approve</button>
        <button disabled={!notes[e.id]?.trim()} onClick={() => decide(e.id, false)}>Reject</button>
        {e.decision === 'NEEDS_INFO' && <Correct entry={e} onDone={load} />}
      </div>
    </section>)}
  </div>);

  return (<div className="dash panel">
    <div className="heading"><h2>Approval rules <small>version {data.rules.version}</small></h2></div>
    <div className="stats">
      {FIELDS.map(([k, label]) => <label className="stat" key={k}><span>{label}</span><input className="num" type="number" value={rules[k] ?? ''} onChange={e => { setSaved(''); setRules({ ...rules, [k]: e.target.value }); }} /></label>)}
    </div>
    <section>
      <label>Judge policy (plain English)<textarea rows={4} value={rules.judgeText ?? ''} onChange={e => { setSaved(''); setRules({ ...rules, judgeText: e.target.value }); }} /></label>
      <button className="primary" onClick={async () => { await post('/api/rules', rules); await load(); setSaved('Saved'); }}>Save rules</button> <span role="status">{saved}</span>
    </section>
    <div className="heading"><h2>Approved vendors</h2></div>
    <div className="chips">{data.vendors.map((v: any) => <span className="tag" key={v.vendor}>{v.vendor}</span>)}</div>
    <div className="heading"><h2>Purchase orders <small>{data.pos.length} lines</small></h2></div>
    <section className="scroll">
      <table><thead><tr>{['PO', 'Vendor', 'Item', 'Quantity', 'Unit price', 'PO total with tax'].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{data.pos.map((p: any) => <tr key={p.po_number + p.line_no}><td>{p.po_number}</td><td>{p.vendor}</td><td>{p.item}</td><td>{p.quantity}</td><td>{inr(p.unit_price)}</td><td>{inr(p.po_total_incl_tax)}</td></tr>)}</tbody></table>
    </section>
  </div>);
}
