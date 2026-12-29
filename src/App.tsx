import { useState } from 'react';
import './App.css';
import Panels from './Panels';

const STEPS = ['Extract', 'Match', 'Judge', 'Verify online', 'Reason', 'Decision'];
const SAMPLES = [['Clean match', '01_clean_match.pdf'], ['Bundled, tax included', '02_bundled_tax_included.pdf'],
  ['Missing number', '03_missing_number_scanned.png'], ['Unapproved vendor', '05_unapproved_vendor.pdf'], ['Price mismatch', 'meridian-inv-204.pdf']];

export default function App() {
  const [ev, setEv] = useState<Record<number, any>>({});
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [comment, setComment] = useState('');
  const add = (m: string) => setLog(l => [...l, `${new Date().toLocaleTimeString()}  ${m}`]);
  const result = ev[6]?.result;

  async function process(file: File) {
    setEv({}); setError(''); setBusy(true); setComment(''); add(`Received ${file.name}`);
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
          setEv(e => ({ ...e, [m.step]: m }));
          if (m.status !== 'running') add(`${STEPS[m.step - 1]}: ${m.result?.decision ?? m.status}`);
        }
      }
    } catch (e: any) { setError(e.message); add(e.message); }
    setBusy(false);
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
        {SAMPLES.map(([label, file]) => <button key={file} disabled={busy} onClick={() => sample(file)}>{label}</button>)}
        <button disabled={busy} onClick={async () => { await fetch('/api/reset', { method: 'POST' }); setEv({}); setLog([]); }}>Reset demo</button>
        <label className="upload">Upload PDF or PNG
          <input type="file" accept=".pdf,.png" disabled={busy} onChange={e => { const f = e.target.files?.[0]; if (f) process(f); e.target.value = ''; }} />
        </label>
      </header>
      <ol className="steps">
        {STEPS.map((s, i) => <li key={s} className={ev[i + 1]?.status ?? 'waiting'}><b>{i + 1}. {s}</b><div>{ev[i + 1]?.status ?? 'waiting'}</div></li>)}
      </ol>
      {error && <p className="error" role="alert">{error}</p>}
      <main>
        <section>
          <h2>What was read</h2>
          {ev[1]?.inv && Object.entries(ev[1].inv).map(([k, v]) => <div className="row" key={k}><span>{k.replaceAll('_', ' ')}</span>
            <span>{v == null ? 'missing' : Array.isArray(v) ? v.map((l: any) => `${l.description}: ${l.quantity} × ${l.unit_price}`).join('; ') : String(v)}</span></div>)}
        </section>
        <section>
          <h2>What was checked</h2>
          {ev[2]?.checks.map((c: any, i: number) => <div className="row" key={i}><span>{c.label}<small>{c.source}</small></span><span className={c.ok ? 'ok' : 'bad'}>{c.ok ? '✓ Passed' : '✕ Failed'}</span></div>)}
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
      <Panels refresh={log.length} />
      <section><h2>Audit trail</h2>{log.map((l, i) => <div className="row" key={i}>{l}</div>)}</section>
    </div>
  );
}
