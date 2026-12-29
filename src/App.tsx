import { useState } from 'react';
import './App.css';
import Panels from './Panels';
import Dashboard from './Dashboard';

const STEPS = ['Extract', 'Match', 'Judge', 'Verify online', 'Reason', 'Decision'];
const SAMPLES = [['Clean match', '01_clean_match.pdf'], ['Bundled, tax included', '02_bundled_tax_included.pdf'],
  ['Missing number', '03_missing_number_scanned.png'], ['Unapproved vendor', '05_unapproved_vendor.pdf'], ['Price mismatch', 'meridian-inv-204.pdf'],
  ['Split PO 1', 'split_po_part1.pdf'], ['Split PO 2', 'split_po_part2.pdf'], ['Split PO 3', 'split_po_part3.pdf']];

export default function App() {
  const [ev, setEv] = useState<Record<string, any>>({});
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const add = (m: string) => setLog(l => [...l, `${new Date().toLocaleTimeString()}  ${m}`]);
  const [view, setView] = useState('run');
  const [fileName, setFileName] = useState('');
  const [preview, setPreview] = useState<{ url: string; pdf: boolean }>();
  const [batch, setBatch] = useState<{ name: string; status: string }[]>([]);
  const result = ev[6]?.result;
  const secs = (i: number) => ev[i]?.at && (i === 1 ? ev.start : ev[i - 1]?.at) ? ((ev[i].at - (i === 1 ? ev.start : ev[i - 1].at)) / 1000).toFixed(1) + ' s' : '';

  async function process(file: File) {
    let outcome = '';
    setFileName(file.name); setPreview({ url: URL.createObjectURL(file), pdf: file.name.toLowerCase().endsWith('.pdf') }); setEv({ 1: { status: 'running' } }); setError(''); setBusy(true); setComment(''); add(`Received ${file.name}`);
    try {
      const data = await new Promise<string>((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(file);
      });
      const res = await fetch('/api/process', { method: 'POST', body: JSON.stringify({ name: file.name, type: file.type, data }) });
      if (!res.ok || !res.body) throw new Error('Server error. Check the terminal and try again.');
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
          if (m.result) outcome = m.result.decision;
          if (m.status === 'running') { setEv(e => ({ ...e, start: m.at, 1: { status: 'running' } } as any)); continue; }
          setEv(e => ({ ...e, [m.step]: m, ...(m.step < 6 ? { [m.step + 1]: { status: 'running' } } : {}) }));
          await new Promise(r => setTimeout(r, 350));
          add(`${STEPS[m.step - 1]}: ${m.result?.decision ?? m.status}`);
        }
      }
    } catch (e: any) {
      setError(e.message); add(e.message);
      setEv(prev => Object.fromEntries(Object.entries(prev).map(([k, v]: any) => [k, v?.status === 'running' ? { status: 'fail' } : v])) as any);
    }
    setBusy(false);
    return outcome || 'FAILED';
  }
  async function runBatch(list: File[]) {
    if (!list.length) return;
    const chosen = list.slice(0, 10);
    setBatch(chosen.map(f => ({ name: f.name, status: 'Waiting' })));
    const mark = (i: number, status: string) => setBatch(b => b.map((x, k) => k === i ? { ...x, status } : x));
    setBusy(true);
    for (let i = 0; i < chosen.length; i++) {
      mark(i, 'Processing');
      mark(i, await process(chosen[i]));
      if (i < chosen.length - 1) { setBusy(true); await new Promise(r => setTimeout(r, 2000)); }
    }
  }
  async function sample(name: string) {
    const blob = await (await fetch('/samples/' + name)).blob();
    process(new File([blob], name, { type: name.endsWith('.pdf') ? 'application/pdf' : 'image/png' }));
  }
  async function review(approve: boolean) {
    const res = await fetch('/api/review', { method: 'POST', body: JSON.stringify({ id: result.id, approve, comment }) });
    if (res.ok) { add(`Reviewer ${approve ? 'approved' : 'rejected'}: ${comment}`); setEv(e => ({ ...e, 6: { ...e[6], result: { ...result, reviewed: true } } })); }
  }

  return (
    <div className="app">
      <header>
        <h1>Invoice decision desk</h1>
        <nav>{[['run', 'Live run'], ['dash', 'Dashboard'], ['manage', 'Review and rules']].map(([k, label]) => <button key={k} aria-pressed={view === k} onClick={() => setView(k)}>{label}</button>)}</nav>
        <button disabled={busy} onClick={async () => { await fetch('/api/reset', { method: 'POST' }); setEv({}); setLog([]); setFileName(''); setPreview(undefined); setError(''); setView('run'); }}>Reset demo</button>
      </header>
      {view === 'dash' && <Dashboard />}
      {view === 'manage' && <Panels refresh={log.length} />}
      {view === 'run' && <>
      <div className="drop" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); if (!busy) runBatch(Array.from(e.dataTransfer.files).filter(f => /\.(pdf|png)$/i.test(f.name))); }}>
        <label className="upload">Upload invoices (up to 10)
          <input type="file" accept=".pdf,.png" multiple disabled={busy} onChange={e => { runBatch(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
        </label>
        <span>or drop a file here, or try a sample:</span>
        {SAMPLES.map(([label, file]) => <button key={file} disabled={busy} onClick={() => sample(file)}>{label}</button>)}
      </div>
      {fileName && <p role="status">{busy ? 'Processing' : 'Finished'}: <b>{fileName}</b></p>}
      {batch.length > 1 && <section><h2>Batch: {batch.filter(b => !['Waiting', 'Processing'].includes(b.status)).length} of {batch.length} done</h2>
        {batch.map((b, i) => <div className="row" key={i}><span>{b.name}</span><span className={b.status === 'FAILED' ? 'bad' : b.status}>{b.status}</span></div>)}</section>}
      <ol className="steps">
        {STEPS.map((s, i) => <li key={s} className={ev[i + 1]?.status ?? 'waiting'}><b>{i + 1}. {s}</b><div>{ev[i + 1]?.status ?? 'waiting'} {secs(i + 1)}</div></li>)}
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      <main>
        <section>
          <h2>Original invoice</h2>
          {!preview ? <p>Upload an invoice to see it here.</p> : preview.pdf
            ? <iframe className="preview" title="Invoice preview" src={preview.url} />
            : <img className="preview" alt="Uploaded invoice" src={preview.url} />}
        </section>
        <section>
          <h2>What was read</h2>
          {ev[1]?.inv && Object.entries(ev[1].inv).map(([k, v]) => <div className="row" key={k}><span>{k.replaceAll('_', ' ')}</span>
            <span>{v == null ? 'missing' : Array.isArray(v) ? v.map((l: any) => `${l.description}: ${l.quantity} × ${l.unit_price}`).join('; ') : String(v)}</span></div>)}
        </section>
        <section>
          <h2>What was checked</h2>
          {ev[2]?.checks?.map((c: any, i: number) => <div className="row" key={i}><span>{c.label}<small>{c.source}</small></span><span className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✓ Passed' : '✕ Failed'}</span></div>)}
          {ev[3]?.judged?.map((j: any, i: number) => <div className="row" key={'j' + i}><span>Judge: {j.type}<small>{j.evidence}</small></span><span className={j.rule ? 'ok' : 'bad'}>{j.rule ? 'Allowed by ' + j.rule : 'Not dismissed'}</span></div>)}
        </section>
        <section>
          <h2>Decision</h2>
          {result && <>
            <div className={'verdict ' + result.decision}>{result.decision}</div>
            <p>{result.summary}</p>
            <ul>{result.reasons.map((r: string) => <li key={r}>{r}</li>)}{result.assumptions.map((a: string) => <li key={a}>Assumed: {a}</li>)}</ul>
            {result.web && <p>{result.web.note} {result.web.links.map((u: string) => <a key={u} href={u} target="_blank" rel="noreferrer">source </a>)}</p>}
            {result.decision === 'REVIEW' && !result.reviewed && <>
              <textarea aria-label="Reviewer comment" placeholder="Reviewer comment (required)" value={comment} onChange={e => setComment(e.target.value)} />
              <button disabled={!comment.trim()} onClick={() => review(true)}>Approve invoice</button>
              <button disabled={!comment.trim()} onClick={() => review(false)}>Reject invoice</button>
            </>}
          </>}
        </section>
      </main>
      {result?.similar?.length > 0 && <section><h2>Similar past invoices</h2>
        {result.similar.map((x: any, i: number) => <div className="row" key={i}><span>{x.file} · {x.decision}</span><span>{Math.round(x.score * 100)}% similar</span></div>)}</section>}
      <section><h2>Audit trail</h2>{log.map((l, i) => <div className="row" key={i}>{l}</div>)}</section>
      </>}
    </div>
  );
}
