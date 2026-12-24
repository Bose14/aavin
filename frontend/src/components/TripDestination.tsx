/** Where the tanker's milk goes, shown (not edited) on every plant step. The vehicle entry form is where it is chosen. */
export default function TripDestination({ trip }: { trip: { destination_name?: string | null; destination_code?: string | null } | null | undefined }) {
  const value = trip?.destination_name ? `${trip.destination_name}${trip.destination_code ? ` (${trip.destination_code})` : ''}` : '—';
  return (
    <div style={{ marginBottom: 10 }}>
      <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', marginBottom: 3 }}>Destination</label>
      <input className="field-input" value={value} readOnly tabIndex={-1} aria-label="Destination" style={{ width: '100%', background: '#f1f5f9', fontWeight: 700 }} />
    </div>
  );
}
