/** The route and destination of a trip, shown (not edited) on every plant step. Both are chosen on the dispatch form. */
interface Trip { route_name?: string | null; destination_name?: string | null; destination_code?: string | null }

const label: React.CSSProperties = { display: 'block', fontSize: '0.78rem', fontWeight: 700, color: '#1e293b', marginBottom: 3 };

function Field({ name, value }: { name: string; value: string }) {
  return (
    <div style={{ flex: '1 1 180px' }}>
      <label style={label}>{name}</label>
      <input className="field-input" value={value} readOnly tabIndex={-1} aria-label={name} style={{ width: '100%', background: '#f1f5f9', fontWeight: 700 }} />
    </div>
  );
}

/** `routeOnly` for the vehicle entry form, where the destination is still a choice. */
export default function TripDestination({ trip, routeOnly = false }: { trip: Trip | null | undefined; routeOnly?: boolean }) {
  const destination = trip?.destination_name ? `${trip.destination_name}${trip.destination_code ? ` (${trip.destination_code})` : ''}` : '—';
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
      <Field name="Route" value={trip?.route_name || '—'} />
      {!routeOnly && <Field name="Destination" value={destination} />}
    </div>
  );
}
