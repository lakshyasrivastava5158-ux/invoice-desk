import { useEffect, useState } from 'react';

const DECISIONS = ['APPROVE', 'RESOLVE', 'NEEDS_INFO', 'REVIEW', 'REJECT'];
const EMPTY = { decision: 'ALL', from: '', to: '', min: '', max: '', vendor: '' };
const waiting = (e: any) => ['REVIEW', 'NEEDS_INFO'].includes(e.decision) && !e.reviewed;
const status = (e: any) => waiting(e) ? 'Waiting for reviewer' : e.reviewed ? (e.paid ? 'Approved by reviewer' : 'Rejected by reviewer') : e.paid ? 'Queued for payment' : 'Rejected';
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');
const amount = (e: any) => Number(e.inv.total || 0);

export default function Dashboard() {
  const [ledger, setLedger] = useState<any[]>([]);
  const [f, setF] = useState(EMPTY);
  const [name, setName] = useState('');
  const [open, setOpen] = useState('');
  useEffect(() => { fetch('/api/data').then(r => r.json()).then(d => setLedger(d.ledger)); }, []);
  const set = (key: keyof typeof EMPTY) => (e: { target: { value: string } }) => setF(old => ({ ...old, [key]: e.target.value }));

  const all = ledger.filter(e => e.inv && !e.superseded).reverse();
  const runs = all.filter(e => {
    const time = new Date(e.time).getTime();
    return (f.decision === 'ALL' || e.decision === f.decision)
      && (!f.from || time >= new Date(f.from).getTime())
      && (!f.to || time <= new Date(f.to).getTime() + 59999)
      && (!f.min || amount(e) >= Number(f.min))
      && (!f.max || amount(e) <= Number(f.max))
      && String(e.inv.vendor ?? '').toLowerCase().includes(f.vendor.trim().toLowerCase());
  });
  const auto = runs.filter(e => ['APPROVE', 'RESOLVE', 'REJECT'].includes(e.decision)).length;
  const sum = (list: any[]) => list.reduce((s, e) => s + amount(e), 0);

  function exportCsv() {
    const cell = (v: unknown) => '"' + String(v ?? '').replace(/^[=+\-@]/, "'$&").replaceAll('"', '""') + '"';
    const rows = [['time', 'file', 'vendor', 'invoice', 'total', 'po', 'decision', 'status', 'reasons', 'reviewer note'],
      ...runs.map(e => [e.time, e.file, e.inv.vendor, e.inv.invoice_number, e.inv.total, e.po, e.decision, status(e), e.reasons.join('; '), ledger.find(x => x.ref === e.id)?.comment])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = 'invoice_runs.csv'; a.click();
  }

  return (<div className="dash">
    <div className="filters">
      <label>Outcome<select value={f.decision} onChange={set('decision')}><option value="ALL">All outcomes</option>{DECISIONS.map(d => <option key={d}>{d}</option>)}</select></label>
      <label>From<input type="datetime-local" value={f.from} onChange={set('from')} /></label>
      <label>To<input type="datetime-local" value={f.to} onChange={set('to')} /></label>
      <label>Min amount (₹)<input type="number" min="0" value={f.min} onChange={set('min')} /></label>
      <label>Max amount (₹)<input type="number" min="0" value={f.max} onChange={set('max')} /></label>
      <form className="search" onSubmit={e => { e.preventDefault(); setF(old => ({ ...old, vendor: name })); }}>
        <label>Vendor<input type="search" placeholder="Search vendor name" value={name} onChange={e => setName(e.target.value)} /></label>
        <button className="primary" type="submit">Search</button>
      </form>
      <button onClick={() => { setF(EMPTY); setName(''); }}>Clear filters</button>
    </div>
    <div className="kpis">
      {[['Invoices processed', runs.length], ['Decided automatically', runs.length ? Math.round(auto / runs.length * 100) + '%' : '–'],
        ['Waiting for reviewer', runs.filter(waiting).length], ['Value on hold', inr(sum(runs.filter(waiting)))], ['Cleared for payment', inr(sum(runs.filter(e => e.paid)))]]
        .map(([label, value]) => <div className="kpi" key={label}><span>{label}</span><b>{value}</b></div>)}
    </div>
    <div className="heading">
      <h2>Records <small>{runs.length} of {all.length} shown</small></h2>
      <button disabled={!runs.length} onClick={exportCsv}>Export CSV</button>
    </div>
    <section>
      {!runs.length && <p>{all.length ? 'No runs match these filters.' : 'No runs yet. Process an invoice from Live run.'}</p>}
      {runs.map(e => {
        const note = ledger.find(x => x.ref === e.id);
        return <div key={e.id}>
          <button className="run" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? '' : e.id)}>
            <span>{new Date(e.time).toLocaleString()}</span><span>{e.inv.vendor}<small>{e.file}</small></span>
            <span>{inr(amount(e))}</span><span className={'pill ' + e.decision}>{e.decision}</span><span>{status(e)}</span>
          </button>
          {open === e.id && <div className="detail">
            <p>{e.summary}</p>
            <p>Invoice {e.inv.invoice_number ?? 'number missing'} · PO {e.po ?? 'not found'} · {e.model} · rules {e.rules}</p>
            <ul>{e.checks.map((c: any, i: number) => <li key={i} className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✓' : '✕'} {c.label} ({c.source})</li>)}
              {e.assumptions.map((a: string) => <li key={a}>Assumed: {a}</li>)}</ul>
            {note && <p><b>{note.event}:</b> {note.comment}</p>}
          </div>}
        </div>;
      })}
    </section>
  </div>);
}
