import { useEffect, useState } from 'react';

const DECISIONS = ['APPROVE', 'RESOLVE', 'NEEDS_INFO', 'REVIEW', 'REJECT'];
const waiting = (e: any) => ['REVIEW', 'NEEDS_INFO'].includes(e.decision) && !e.reviewed;
const status = (e: any) => waiting(e) ? 'Waiting for reviewer' : e.reviewed ? (e.paid ? 'Approved by reviewer' : 'Rejected by reviewer') : e.paid ? 'Queued for payment' : 'Rejected';
const inr = (n: number) => '₹' + n.toLocaleString('en-IN');

export default function Dashboard() {
  const [ledger, setLedger] = useState<any[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [open, setOpen] = useState('');
  useEffect(() => { fetch('/api/data').then(r => r.json()).then(d => setLedger(d.ledger)); }, []);

  const runs = ledger.filter(e => e.inv && !e.superseded).reverse();
  const auto = runs.filter(e => ['APPROVE', 'RESOLVE', 'REJECT'].includes(e.decision)).length;
  const sum = (list: any[]) => list.reduce((s, e) => s + Number(e.inv.total || 0), 0);
  const shown = runs.filter(e => filter === 'ALL' || e.decision === filter);

  function exportCsv() {
    const cell = (v: unknown) => '"' + String(v ?? '').replace(/^[=+\-@]/, "'$&").replaceAll('"', '""') + '"';
    const rows = [['time', 'file', 'vendor', 'invoice', 'total', 'po', 'decision', 'status', 'reasons', 'reviewer note'],
      ...runs.map(e => [e.time, e.file, e.inv.vendor, e.inv.invoice_number, e.inv.total, e.po, e.decision, status(e), e.reasons.join('; '), ledger.find(x => x.ref === e.id)?.comment])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = 'invoice_runs.csv'; a.click();
  }

  return (<>
    <div className="cards">
      {[['Invoices processed', runs.length], ['Decided automatically', runs.length ? Math.round(auto / runs.length * 100) + '%' : '–'],
        ['Waiting for reviewer', runs.filter(waiting).length], ['Value on hold', inr(sum(runs.filter(waiting)))], ['Cleared for payment', inr(sum(runs.filter(e => e.paid)))]]
        .map(([label, value]) => <div className="card" key={label}><div>{label}</div><b>{value}</b></div>)}
    </div>
    <section>
      <h2>Run history</h2>
      <div className="bar">
        {['ALL', ...DECISIONS].map(d => <button key={d} aria-pressed={filter === d} onClick={() => setFilter(d)}>{d} ({d === 'ALL' ? runs.length : runs.filter(e => e.decision === d).length})</button>)}
        <button disabled={!runs.length} onClick={exportCsv}>Export CSV</button>
      </div>
      {!shown.length && <p>No runs here yet. Process an invoice from the Live run tab.</p>}
      {shown.map(e => {
        const note = ledger.find(x => x.ref === e.id);
        return <div key={e.id}>
          <button className="run" aria-expanded={open === e.id} onClick={() => setOpen(open === e.id ? '' : e.id)}>
            <span>{new Date(e.time).toLocaleString()}</span><span>{e.inv.vendor}<small>{e.file}</small></span>
            <span>{inr(Number(e.inv.total || 0))}</span><span className={'pill ' + e.decision}>{e.decision}</span><span>{status(e)}</span>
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
  </>);
}
