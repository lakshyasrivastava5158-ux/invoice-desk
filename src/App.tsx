import { useCallback, useEffect, useRef, useState } from 'react';
import './App.css';
import Panels from './Panels';
import Dashboard from './Dashboard';

const icon = (d: string) => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const MENU = 'M4 6h16M4 12h16M4 18h16';
const NAV = [['run', 'Live run', 'M7 5l11 7-11 7z'], ['dash', 'Dashboard', 'M5 20V11M12 20V4M19 20v-6'],
  ['queue', 'Review queue', 'M8 6h12M8 12h12M8 18h12M3 6h.01M3 12h.01M3 18h.01'], ['rules', 'Rules and POs', 'M4 8h10M18 8h2M4 16h2M10 16h10M16 6v4M8 14v4']];
const STEPS = ['Extract', 'Match', 'Judge', 'Verify', 'Reason', 'Decision'];
const NEXT: Record<string, string> = { APPROVE: 'Queued for payment.', RESOLVE: 'Queued for payment. Check the assumptions below.',
  NEEDS_INFO: 'Get the missing detail, then use Correct and rerun in the review queue.', REVIEW: 'Check the evidence, then approve or reject.', REJECT: 'No payment. Tell the vendor if needed.' };
const ICON: Record<string, string> = { pass: '✓', fail: '✕', skipped: '–', waiting: '' };
type Run = { file: File; url: string; ev: Record<string, any>; log: string[]; error: string; status: string };
const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const money = (n: unknown) => '₹' + Number(n).toLocaleString('en-IN');
const newRun = (file: File): Run => ({ file, url: URL.createObjectURL(file), ev: {}, log: [], error: '', status: 'Waiting' });

const HEADLINES: [string, string][] = [['Not a duplicate', 'Duplicate invoice'], ['Document is', 'This is a credit note, not a bill'], ['Payee account', 'Bank account differs from our records'],
  ['Goods received', 'Billed for more than was received'], ['Tax rate', 'Tax rate differs from the purchase order'], ['Approved vendor', 'Vendor is not approved'], ['Required fields', 'Required details are missing'],
  ['Totals add up', "Invoice totals don't add up"], ['Currency', 'Currency is not INR'], ['Possible duplicate', 'Possible duplicate invoice'], ['Purchase order found', 'No matching purchase order'],
  ['Part-invoice', "Items don't match the purchase order"], ['Unit price', 'Price is above the purchase order'], ['Quantity', 'Quantity is above the purchase order'], ['Amount within', 'Invoice exceeds the PO balance']];

function headline(result: any) {
  const failed: any[] = result.checks.filter((c: any) => !c.ok);
  if (result.decision === 'APPROVE') return 'Matches the purchase order';
  if (result.decision === 'RESOLVE') return failed.length ? 'Difference is allowed by the rules' : 'Matches after adjustments';
  const hit = HEADLINES.find(([key]) => failed.some(c => c.label.startsWith(key)));
  return (hit?.[1] ?? 'Needs a closer look') + (failed.length > 1 ? ` (+${failed.length - 1} more)` : '');
}

export default function App() {
  const [view, setView] = useState('run');
  const [side, setSide] = useState(true);
  const [staged, setStaged] = useState<File[]>([]);
  const [runs, setRuns] = useState<Run[]>([]);
  const [sel, setSel] = useState(0);
  const [tab, setTab] = useState('checks');
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const [data, setData] = useState<any>({ pos: [], ledger: [] });
  const picker = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => { try { setData(await (await fetch('/api/data')).json()); } catch { /* server not running */ } }, []);
  useEffect(() => { load(); }, [load, view, busy]);
  const patch = (i: number, fn: (r: Run) => Run) => setRuns(all => all.map((r, k) => k === i ? fn(r) : r));
  const note = (i: number, text: string) => patch(i, r => ({ ...r, log: [...r.log, `${new Date().toLocaleTimeString()}  ${text}`] }));
  const add = (list: File[]) => setStaged(s => [...s, ...list.filter(f => /\.(pdf|png)$/i.test(f.name))].slice(0, 10));

  async function process(i: number, file: File) {
    setSel(i); setComment('');
    patch(i, r => ({ ...r, ev: { 1: { status: 'running' } }, error: '', status: 'Processing' }));
    note(i, `Received ${file.name}`);
    try {
      const body = await new Promise<string>((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(file);
      });
      const res = await fetch('/api/process', { method: 'POST', body: JSON.stringify({ name: file.name, type: file.type, data: body }) });
      if (!res.ok || !res.body) throw new Error('Server error. Check the backend and try again.');
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const parts = (buf + value).split('\n');
        buf = parts.pop() ?? '';
        for (const p of parts) {
          const m = JSON.parse(p);
          if (m.error) throw new Error(m.error);
          if (m.status === 'running') { patch(i, r => ({ ...r, ev: { ...r.ev, start: m.at } })); continue; }
          patch(i, r => ({ ...r, status: m.result?.decision ?? r.status, ev: { ...r.ev, [m.step]: m, ...(m.step < 6 ? { [m.step + 1]: { status: 'running' } } : {}) } }));
          note(i, `${STEPS[m.step - 1]}: ${m.result?.decision ?? m.status}`);
          await new Promise(ok => setTimeout(ok, 350));
        }
      }
    } catch (e: any) {
      note(i, e.message);
      patch(i, r => ({ ...r, error: e.message, status: 'FAILED', ev: Object.fromEntries(Object.entries(r.ev).map(([k, v]: any) => [k, v?.status === 'running' ? { status: 'fail' } : v])) }));
    }
  }
  async function runAll() {
    const files = staged;
    runs.forEach(r => URL.revokeObjectURL(r.url));
    setRuns(files.map(newRun)); setStaged([]); setBusy(true);
    for (let i = 0; i < files.length; i++) await process(i, files[i]);
    setBusy(false);
  }
  async function retry() { setBusy(true); await process(sel, runs[sel].file); setBusy(false); }
  async function reset() {
    if (!confirm('Clear all history and restore the default rules?')) return;
    await fetch('/api/reset', { method: 'POST' }); setRuns([]); setStaged([]); setSel(0); setView('run'); load();
  }

  const run = runs[sel];
  const ev = run?.ev ?? {};
  const result = ev[6]?.result;
  async function review(approve: boolean) {
    const res = await fetch('/api/review', { method: 'POST', body: JSON.stringify({ id: result.id, approve, comment }) });
    if (!res.ok) return;
    note(sel, `Reviewer ${approve ? 'approved' : 'rejected'}: ${comment}`);
    patch(sel, r => ({ ...r, ev: { ...r.ev, 6: { ...r.ev[6], result: { ...result, reviewed: true } } } }));
    load();
  }
  const waiting = data.ledger.filter((e: any) => ['REVIEW', 'NEEDS_INFO'].includes(e.decision) && !e.reviewed).length;
  const secs = (i: number) => { const from = i === 1 ? ev.start : ev[i - 1]?.at; return ev[i]?.at && from ? ((ev[i].at - from) / 1000).toFixed(1) + ' s' : ''; };

  const checks: any[] = ev[2]?.checks ?? [];
  const passed = checks.filter(c => c.ok);
  const check = (c: any, k: number) => <div className="row" key={k}><span>{c.label}<small>{c.source}</small></span><span className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✓ Passed' : '✕ Failed'}</span></div>;
  const lines: any[] = data.pos.filter((p: any) => p.po_number === result?.po);
  const rows: [string, number, number, (n: number) => string][] = [];
  if (result && lines.length) {
    for (const l of result.inv.line_items) {
      const p = lines.find(x => norm(x.item) === norm(l.description));
      if (!p) continue;
      const price = result.inv.tax_included ? l.unit_price / (1 + p.tax_rate_pct / 100) : Number(l.unit_price);
      rows.push(['Unit price', Number(p.unit_price), Math.round(price * 100) / 100, money], ['Quantity', Number(p.quantity), Number(l.quantity), String]);
    }
    const balance = checks.map(c => /PO balance ([\d.]+)/.exec(c.label)?.[1]).find(Boolean);
    rows.push(['Total (PO balance left)', Number(balance ?? lines[0].po_total_incl_tax), Number(result.inv.total), money]);
  }

  return (
    <div className="shell">
      {side && <nav className="side">
        <div className="brand"><b>Invoice desk</b><button className="icon" aria-label="Hide sidebar" onClick={() => setSide(false)}>{icon(MENU)}</button></div>
        {NAV.map(([k, label, d], n) => <div key={k} className="group">
          {n === 0 && <span className="label">WORKSPACE</span>}{n === 3 && <span className="label">SETUP</span>}
          <button aria-pressed={view === k} onClick={() => setView(k)}>{icon(d)}<span>{label}</span>{k === 'queue' && waiting > 0 && <em>{waiting}</em>}</button>
        </div>)}
        <button className="reset" disabled={busy} onClick={reset}>Reset demo</button>
      </nav>}
      <div className="page">
        <header className="top">
          {!side && <button className="icon" aria-label="Show sidebar" onClick={() => setSide(true)}>{icon(MENU)}</button>}
          <h1>{NAV.find(n => n[0] === view)?.[1]}</h1>
          {view === 'run' && runs.length > 0 && <button className="primary choose" disabled={busy} onClick={() => picker.current?.click()}>Choose files</button>}
          <input ref={picker} type="file" accept=".pdf,.png" multiple hidden onChange={e => { add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        </header>
        {view === 'dash' && <Dashboard />}
        {(view === 'queue' || view === 'rules') && <Panels key={view} only={view} refresh={0} />}
        {view === 'run' && <>
          {(!runs.length || staged.length > 0) && <div className="uploader">
            <div className="box" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) add(Array.from(e.dataTransfer.files)); }}>
              {!staged.length ? <>
                <button className="primary" disabled={busy} onClick={() => picker.current?.click()}>Choose files</button>
                <span className="muted">or drop files here · PDF or PNG, up to 10</span>
              </> : <>
                <button className="plus" aria-label="Add files" title="Add files" disabled={busy || staged.length >= 10} onClick={() => picker.current?.click()}>+</button>
                <ul className="files">{staged.map((f, k) => <li key={k}><span>{f.name}</span><button aria-label={`Remove ${f.name}`} onClick={() => setStaged(s => s.filter((_, x) => x !== k))}>×</button></li>)}</ul>
              </>}
            </div>
            {staged.length > 0 && <div className="actions"><button onClick={() => setStaged([])}>Cancel</button><button className="primary" disabled={busy} onClick={runAll}>Run</button></div>}
          </div>}
          {runs.length > 1 && <div className="chips">{runs.map((r, k) => <button key={k} disabled={busy} aria-pressed={k === sel} onClick={() => { setSel(k); setComment(''); }}>{r.file.name} · {r.status}</button>)}</div>}
          {run && <ol className={'steps' + (busy ? ' busy' : '')}>
            {STEPS.map((s, k) => { const st = ev[k + 1]?.status ?? 'waiting'; return <li key={s}>
              <button className={st} disabled={busy || !run} onClick={() => setTab(k === 0 ? 'data' : k < 4 ? 'checks' : 'log')}>
                <span className="head"><b>{k + 1}. {s}</b>
                  {st === 'running' ? <span className="spinner" role="status" aria-label="In progress" /> : <span className={'badge ' + st} role="img" aria-label={st}>{ICON[st]}</span>}</span>
                <span>{secs(k + 1)}</span>
              </button></li>; })}
          </ol>}
          {run?.error && <p className="error" role="alert">{run.error} <button disabled={busy} onClick={retry}>Try again</button></p>}
          {result && <section className={'banner ' + result.decision}>
            <div className="verdict">{result.decision}</div>
            <p className="headline">{headline(result)}</p>
            <p className="why">{result.summary}</p>
            <p className="muted">Next: {result.reviewed ? 'Reviewer decision recorded.' : NEXT[result.decision]}</p>
            {result.decision === 'REVIEW' && !result.reviewed && <div className="chips">
              <input aria-label="Reviewer comment" placeholder="Comment (required)" value={comment} onChange={e => setComment(e.target.value)} />
              <button disabled={!comment.trim()} onClick={() => review(true)}>Approve</button>
              <button disabled={!comment.trim()} onClick={() => review(false)}>Reject</button>
            </div>}
          </section>}
          {run && <div className="split">
            <section>
              <h2>{run.file.name}</h2>
              {/\.pdf$/i.test(run.file.name) ? <iframe className="preview" title="Invoice preview" src={run.url} /> : <img className="preview" alt="Uploaded invoice" src={run.url} />}
            </section>
            <section>
              <div className="chips">{[['checks', 'Checks'], ['data', 'Extracted data'], ['log', 'Audit trail']].map(([k, label]) => <button key={k} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}</button>)}</div>
              {tab === 'checks' && <>
                {rows.length > 0 && <table><thead><tr><th></th><th>Purchase order</th><th>Invoice</th><th>Difference</th></tr></thead>
                  <tbody>{rows.map(([label, a, b, f], k) => <tr key={k}><td>{label}</td><td>{f(a)}</td><td>{f(b)}</td>
                    <td className={b > a ? 'bad' : 'ok'}>{b === a ? '✓ Same' : (b > a ? '✕ +' : '✓ −') + f(Math.round(Math.abs(b - a) * 100) / 100)}</td></tr>)}</tbody></table>}
                {checks.filter(c => c.label === 'Rules applied').map(c => <p key="rule"><b>{c.source}</b></p>)}
                {checks.filter(c => !c.ok).map(check)}
                {ev[3]?.judged?.map((j: any, k: number) => <div className="row" key={'j' + k}><span>Judge: {j.type}<small>{j.evidence}</small></span><span className={j.rule ? 'ok' : 'bad'}>{j.rule ? 'Allowed by ' + j.rule : 'Not allowed'}</span></div>)}
                {passed.length > 0 && <details><summary>✓ {passed.length} checks passed</summary>{passed.map(check)}</details>}
                {result?.assumptions.map((a: string) => <p key={a}>Assumed: {a}</p>)}
                {result?.web && <p>{result.web.note} {result.web.links.map((u: string) => <a key={u} href={u} target="_blank" rel="noreferrer">source </a>)}</p>}
                {result?.similar?.map((x: any, k: number) => <p className="muted" key={k}>Similar past invoice: {x.file} ({Math.round(x.score * 100)}%)</p>)}
              </>}
              {tab === 'data' && ev[1]?.inv && Object.entries(ev[1].inv).map(([k, v]) => <div className="row" key={k}><span>{k.replaceAll('_', ' ')}</span>
                <span>{v == null ? 'missing' : Array.isArray(v) ? v.map((l: any) => `${l.description}: ${l.quantity} × ${l.unit_price}`).join('; ') : String(v)}</span></div>)}
              {tab === 'log' && run.log.map((l, k) => <div className="row" key={k}>{l}</div>)}
            </section>
          </div>}
        </>}
      </div>
    </div>
  );
}
