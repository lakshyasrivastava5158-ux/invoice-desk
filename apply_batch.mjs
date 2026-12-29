import { readFileSync, writeFileSync } from 'node:fs';

const files = {};
function edit(file, anchor, make) {
  files[file] ??= readFileSync(file, 'utf8');
  if (files[file].split(anchor).length !== 2) throw new Error(`Could not find the expected line in ${file}. Nothing was changed.`);
  files[file] = files[file].replace(anchor, () => make(anchor));
}
if (readFileSync('src/App.tsx', 'utf8').includes('runBatch')) throw new Error('Already applied.');
const A = 'src/App.tsx', D = 'src/Dashboard.tsx';

edit(A, "const [fileName, setFileName] = useState('');", a => a + "\n  const [batch, setBatch] = useState<{ name: string; status: string }[]>([]);");
edit(A, 'async function process(file: File) {', a => a + "\n    let outcome = '';");
edit(A, "setView('run'); setEv({ 1:", () => 'setEv({ 1:');
edit(A, 'if (m.error) throw new Error(m.error);', a => a + '\n          if (m.result) outcome = m.result.decision;');
edit(A, 'setBusy(false);', a => a + "\n    return outcome || 'FAILED';");
edit(A, 'async function sample(name: string) {', a => `async function runBatch(list: File[]) {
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
  ` + a);
edit(A, 'accept=".pdf,.png" disabled={busy}', () => 'accept=".pdf,.png" multiple disabled={busy}');
edit(A, "const f = e.target.files?.[0]; if (f) process(f); e.target.value = '';", () => "runBatch(Array.from(e.target.files ?? [])); e.target.value = '';");
edit(A, 'const f = e.dataTransfer.files[0]; if (f && !busy) process(f);', () => 'if (!busy) runBatch(Array.from(e.dataTransfer.files).filter(f => /\\.(pdf|png)$/i.test(f.name)));');
edit(A, 'Upload PDF or PNG', () => 'Upload invoices (up to 10)');
edit(A, '<ol className="steps">', a => `{batch.length > 1 && <section><h2>Batch: {batch.filter(b => !['Waiting', 'Processing'].includes(b.status)).length} of {batch.length} done</h2>
        {batch.map((b, i) => <div className="row" key={i}><span>{b.name}</span><span className={b.status === 'FAILED' ? 'bad' : b.status}>{b.status}</span></div>)}</section>}
      ` + a);

edit(D, "'status', 'reasons']", () => "'status', 'reasons', 'reviewer note']");
edit(D, "status(e), e.reasons.join('; ')]", () => "status(e), e.reasons.join('; '), ledger.find(x => x.ref === e.id)?.comment]");

for (const [file, text] of Object.entries(files)) writeFileSync(file, text);
console.log('Done: batch upload added and reviewer notes included in CSV.');
