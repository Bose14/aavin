import { useState } from 'react';
import { createPortal } from 'react-dom';
import CreateTankerModal from './CreateTankerModal';

/** A small "+ Create tanker" link for forms that pick a tanker, so a missing tanker can be added without leaving the form. */
export default function InlineCreateTanker({ onCreated }: { onCreated: (vehicleNumber: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}
        style={{ background: 'none', border: 'none', padding: 0, color: 'var(--primary)', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline' }}>
        + Create tanker
      </button>
      {open && createPortal(
        <CreateTankerModal isOpen zIndex={10050} onClose={() => setOpen(false)}
          onSuccess={(t) => { setOpen(false); onCreated(t.vehicle_number); }} />,
        document.body,
      )}
    </>
  );
}
