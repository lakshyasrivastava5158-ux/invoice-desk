import { readFileSync, writeFileSync } from 'node:fs';

const endpoint = `if (req.method === 'POST' && req.url === '/api/correct') {
      const { id, fields, comment } = await body(req);
      const ledger = await loadLedger(), old = ledger.find(x => x.id === id);
      const inv = { ...old?.inv }, changes = [], money = ['subtotal', 'tax', 'total'];
      for (const k of ['vendor', 'invoice_number', 'invoice_date', 'po_reference', 'currency', ...money]) {
        const v = String(fields?.[k] ?? '').trim();
        if (!v || v === String(old?.inv[k] ?? '')) continue;
        inv[k] = money.includes(k) ? Number(v) : v;
        changes.push(k + ': ' + (old?.inv[k] ?? 'missing') + ' -> ' + v);
      }
      if (old?.decision !== 'NEEDS_INFO' || old.reviewed || !comment?.trim() || !changes.length || money.some(k => Number.isNaN(inv[k]))) { res.writeHead(400); return res.end(); }
      const m = await match(inv, ledger.filter(x => x.id !== id));
      let decision = m.outcome === 'APPROVE' ? 'RESOLVE' : m.outcome, judged = [];
      if (m.exceptions.length && RANK[decision] <= 1) {
        judged = await llmJudge(judge(m, inv), inv, m.R);
        decision = judged.every(j => j.rule) ? 'RESOLVE' : 'REVIEW';
      }
      const reasons = m.checks.filter(c => !c.ok).map(c => c.label + ' (' + c.source + ')');
      const entry = { ...old, id: randomUUID(), time: new Date().toISOString(), inv, po: m.po, checks: m.checks, judged, reasons,
        assumptions: [...m.assumptions, 'Corrected by reviewer: ' + changes.join(', ')], rules: 'v' + m.R.version,
        web: decision === 'REVIEW' ? await verify(inv.vendor) : null, summary: reasons.join('. ') || 'All checks passed after correction.',
        decision, paid: RANK[decision] <= 1, corrects: id };
      old.reviewed = true; old.superseded = true; old.paid = false;
      ledger.push(entry, { time: entry.time, event: 'Reviewer corrected', ref: entry.id, comment: comment + ' (' + changes.join(', ') + ')' });
      await saveLedger(ledger);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ decision, summary: entry.summary }));
    }
    `;

const component = `import { useState } from 'react';

const KEYS = ['vendor', 'invoice_number', 'invoice_date', 'po_reference', 'currency', 'subtotal', 'tax', 'total'];

export default function Correct({ entry, onDone }: { entry: any; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(KEYS.map(k => [k, String(entry.inv[k] ?? '')])));
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function rerun() {
    setBusy(true); setMessage('Running checks again...');
    try {
      const res = await fetch('/api/correct', { method: 'POST', body: JSON.stringify({ id: entry.id, fields, comment: reason }) });
      if (!res.ok) throw new Error();
      const out = await res.json();
      alert('New decision: ' + out.decision + '. ' + out.summary);
      onDone();
    } catch { setMessage('Not saved. Change at least one field and check that amounts are numbers.'); }
    setBusy(false);
  }
  if (!open) return <button onClick={() => setOpen(true)}>Correct and rerun</button>;
  return (
    <div className="detail">
      {KEYS.map(k => <label className="row" key={k}>{k.replaceAll('_', ' ')}<input value={fields[k]} onChange={e => setFields({ ...fields, [k]: e.target.value })} /></label>)}
      <label className="row">Reason and source (required)<input value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button disabled={busy || !reason.trim()} onClick={rerun}>Run checks again</button>
      <p role="status">{message}</p>
    </div>
  );
}
`;

const files = {};
function edit(file, anchor, make) {
  files[file] ??= readFileSync(file, 'utf8');
  if (files[file].split(anchor).length !== 2) throw new Error(`Could not find the expected line in ${file}. Nothing was changed.`);
  files[file] = files[file].replace(anchor, () => make(anchor));
}
if (readFileSync('server.mjs', 'utf8').includes('/api/correct')) throw new Error('Already applied.');
edit('server.mjs', "if (req.method === 'POST' && req.url === '/api/reset')", a => endpoint + a);
edit('src/Panels.tsx', 'const FIELDS =', a => "import Correct from './Correct';\n\n" + a);
edit('src/Panels.tsx', 'onClick={() => decide(e.id, false)}>Reject</button>', a => a + "\n          {e.decision === 'NEEDS_INFO' && <Correct entry={e} onDone={load} />}");
edit('src/Dashboard.tsx', 'ledger.filter(e => e.inv).reverse()', () => 'ledger.filter(e => e.inv && !e.superseded).reverse()');
for (const [file, text] of Object.entries(files)) writeFileSync(file, text);
writeFileSync('src/Correct.tsx', component);
console.log('Done: correct and rerun added.');
