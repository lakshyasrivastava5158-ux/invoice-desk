import { useCallback, useEffect, useState } from 'react';

import Correct from './Correct';

const FIELDS = [['tolerancePct', 'Tolerance %'], ['smallDiff', 'R4 small difference (INR)'], ['extraCapPct', 'Cap for R1 to R3 %']];
const post = (url: string, data: unknown) => fetch(url, { method: 'POST', body: JSON.stringify(data) });

export default function Panels({ refresh }: { refresh: number }) {
  const [tab, setTab] = useState('');
  const [data, setData] = useState<any>(null);
  const [rules, setRules] = useState<any>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    const d = await (await fetch('/api/data')).json();
    setData(d); setRules(d.rules);
  }, []);
  useEffect(() => { load(); }, [load, refresh]);
  const queue = data?.ledger.filter((e: any) => ['REVIEW', 'NEEDS_INFO'].includes(e.decision) && !e.reviewed) ?? [];
  const decide = async (id: string, approve: boolean) => { await post('/api/review', { id, approve, comment: notes[id] }); load(); };

  return (
    <section>
      {[['queue', `Review queue (${queue.length})`], ['rules', 'Rules'], ['po', 'Purchase orders']].map(([k, label]) =>
        <button key={k} aria-pressed={tab === k} onClick={() => { setTab(tab === k ? '' : k); load(); }}>{label}</button>)}
      {tab === 'queue' && (queue.length ? queue.map((e: any) => <div className="row" key={e.id}>
        <span>{e.file} · {e.inv.vendor} · {e.inv.total}<small>{e.decision}: {e.reasons.join('. ')}</small></span>
        <span>
          <input aria-label="Comment" placeholder="Comment (required)" value={notes[e.id] ?? ''} onChange={ev => setNotes({ ...notes, [e.id]: ev.target.value })} />
          <button disabled={!notes[e.id]?.trim()} onClick={() => decide(e.id, true)}>Approve</button>
          <button disabled={!notes[e.id]?.trim()} onClick={() => decide(e.id, false)}>Reject</button>
          {e.decision === 'NEEDS_INFO' && <Correct entry={e} onDone={load} />}
        </span></div>) : <p>Nothing is waiting for review.</p>)}
      {tab === 'rules' && data && <div>
        {FIELDS.map(([k, label]) => <label className="row" key={k}>{label}<input type="number" value={rules[k]} onChange={e => setRules({ ...rules, [k]: e.target.value })} /></label>)}
        <label>Judge policy (plain English)<textarea rows={4} value={rules.judgeText} onChange={e => setRules({ ...rules, judgeText: e.target.value })} /></label>
        <button onClick={async () => { await post('/api/rules', rules); load(); }}>Save rules (now v{data.rules.version})</button>
      </div>}
      {tab === 'po' && data && <>
        <p>Approved vendors: {data.vendors.map((v: any) => v.vendor).join(', ')}</p>
        {data.pos.map((p: any) => <div className="row" key={p.po_number + p.line_no}><span>{p.po_number} · {p.vendor} · {p.item}</span><span>{p.quantity} × {p.unit_price}</span></div>)}
      </>}
    </section>
  );
}
