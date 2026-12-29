import { useState } from 'react';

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
