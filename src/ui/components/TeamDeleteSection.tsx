import { useState } from 'react';
import { Button, OverlayDialog, TextField } from '../design-system';

export function TeamDeleteSection({ teamName, onDelete }: { teamName: string; onDelete: (name: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function close() { if (!busy) { setOpen(false); setName(''); setError(''); } }
  async function confirm() {
    if (name !== teamName || busy) return;
    setBusy(true);
    setError('');
    try { await onDelete(name); setOpen(false); }
    catch (err) { setError(err instanceof Error ? err.message : 'No se pudo eliminar el equipo.'); }
    finally { setBusy(false); }
  }
  return <section className="form-stack">
    <h2>Zona de peligro</h2>
    <p>Eliminar el equipo borra sus datos para todos sus integrantes.</p>
    <Button variant="danger" onClick={() => setOpen(true)}>Eliminar equipo</Button>
    <OverlayDialog open={open} title="Eliminar equipo" onClose={close}>
      <div className="form-stack">
        <p>Se borrarán permanentemente las canciones, setlists, agenda, asistencia y membresías de <strong>{teamName}</strong> para todos sus integrantes.</p>
        <TextField id="delete-team-name" label="Escribe el nombre exacto del equipo" value={name} onChange={e => setName(e.target.value)} disabled={busy} />
        {error && <p role="alert">{error}</p>}
        <Button variant="danger" disabled={name !== teamName} loading={busy} onClick={() => void confirm()}>Eliminar permanentemente</Button>
        <Button variant="secondary" disabled={busy} onClick={close}>Cancelar</Button>
      </div>
    </OverlayDialog>
  </section>;
}
