import { useEffect, useState } from 'react';
import api from '../lib/api';
import { getLocalTodayIso } from '../lib/format';
import { MotionModal } from './Motion';
import SearchSelect from './SearchSelect';
import { toOptions } from '../lib/searchOptions';

export const VEHICLE_CAPACITIES_KG = [
  1400, 5000, 8000, 9000, 9100, 9200, 9500, 10000, 11000, 11600,
  11800, 11900, 12000, 14000, 14600, 15000, 15100, 15160, 15300, 15500,
  15900, 16000, 16900, 17000, 18000, 19600, 20000, 20400, 21000, 22000,
  23000, 24000, 25000, 27000, 30000, 200000,
] as const;

export const OWNERSHIP_TYPES = ['Private', 'Union', 'Federation'] as const;
export const VEHICLE_TYPES = ['Registered', 'Unregistered'] as const;
export const CELL_COUNTS = [1, 2, 3] as const;

/** An existing tanker, for editing */
export interface TankerEditData {
  id: string;
  vehicle_number: string;
  ownership_type?: string | null;
  contractor_name: string;
  from_date?: string | null;
  vehicle_type?: 'Registered' | 'Unregistered' | null;
  vehicle_capacity_kg: number;
  number_of_cells: number;
  supplier_name: string;
  contract_period?: string | null;
  destination_id?: string | null;
}

interface DestinationOption { id: string; code: string; name: string }

interface Props {
  isOpen: boolean;
  /** Set to edit this tanker: the same form, filled in */
  initial?: TankerEditData | null;
  onClose: () => void;
  onSuccess: (tanker: { vehicle_number: string }) => void;
  /** Raise above another modal when opened from inside a form. */
  zIndex?: number;
}

export default function CreateTankerModal({ isOpen, onClose, onSuccess, zIndex = 1050, initial = null }: Props) {
  const editing = !!initial;
  const [vehicleNo, setVehicleNo] = useState(initial?.vehicle_number ?? '');
  const [ownershipType, setOwnershipType] = useState<(typeof OWNERSHIP_TYPES)[number]>((OWNERSHIP_TYPES as readonly string[]).includes(initial?.ownership_type ?? '') ? (initial!.ownership_type as (typeof OWNERSHIP_TYPES)[number]) : 'Private');
  const [contractor, setContractor] = useState(initial?.contractor_name ?? '');
  const [fromDate, setFromDate] = useState(() => initial?.from_date || getLocalTodayIso());
  const [vehicleType, setVehicleType] = useState<'' | 'Registered' | 'Unregistered'>(initial?.vehicle_type ?? '');
  const [vehicleCapacityKg, setVehicleCapacityKg] = useState(initial ? String(initial.vehicle_capacity_kg) : '');
  const [numberOfCells, setNumberOfCells] = useState(initial ? String(initial.number_of_cells) : '');
  const [unionName, setUnionName] = useState(initial?.supplier_name ?? '');
  const [contractPeriod, setContractPeriod] = useState(initial?.contract_period ?? '');
  const [destinationId, setDestinationId] = useState(initial?.destination_id ?? '');
  const [destinations, setDestinations] = useState<DestinationOption[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    api.get<DestinationOption[]>('/tanker/destinations').then((r) => { if (!cancelled) setDestinations(r.data || []); }).catch(() => { /* optional */ });
    return () => { cancelled = true; };
  }, [isOpen]);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation(); // when opened inside another form, do not submit that one
    if (!vehicleNo.trim()) {
      setError('Vehicle No is required.');
      return;
    }
    if (!contractor.trim()) {
      setError('Contractor is required.');
      return;
    }
    if (!fromDate.trim()) {
      setError('From Date is required.');
      return;
    }
    if (!vehicleCapacityKg) {
      setError('Vehicle Capacity(Kgs) is required.');
      return;
    }
    if (!numberOfCells) {
      setError('No.of Cells is required.');
      return;
    }
    if (!unionName.trim()) {
      setError('UNION is required.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const body = {
        vehicle_number: vehicleNo.trim().toUpperCase(),
        ownership_type: ownershipType,
        contractor_name: contractor.trim(),
        from_date: fromDate,
        vehicle_type: vehicleType || null,
        vehicle_capacity_kg: Number(vehicleCapacityKg),
        number_of_cells: Number(numberOfCells),
        supplier_name: unionName.trim(),
        contract_period: contractPeriod.trim() || null,
        destination_id: destinationId || null,
      };
      const res = initial ? await api.put(`/tanker/registered/${initial.id}`, body) : await api.post('/tanker/create', body);
      onSuccess(res.data || { vehicle_number: vehicleNo.trim().toUpperCase() });
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.error || (err as Error)?.message || 'Failed to save the tanker.');
    } finally {
      setSubmitting(false);
    }
  };

  const labelStyle: React.CSSProperties = {
    textAlign: 'right',
    fontWeight: 600,
    fontSize: '0.88rem',
    color: '#0f172a',
    paddingRight: '12px',
    whiteSpace: 'nowrap',
  };

  const inputStyle: React.CSSProperties = {
    width: '220px',
    maxWidth: '100%',
    height: '32px',
    padding: '4px 8px',
    border: '1px solid #94a3b8',
    borderRadius: '4px',
    fontSize: '0.88rem',
    backgroundColor: '#ffffff',
  };

  return (
    <MotionModal
      onClose={onClose}
      ariaLabel={editing ? 'Edit Tanker' : 'Create New Tanker'}
      backdropStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex }}
      panelStyle={{
        width: '100%',
        maxWidth: '540px',
        backgroundColor: '#ffffff',
        borderRadius: '8px',
        overflow: 'hidden',
        boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.25)',
        border: '1px solid #cbd5e1',
      }}
    >
        <div
          style={{
            backgroundColor: '#52525b',
            color: '#ffffff',
            padding: '0.6rem 1rem',
            fontSize: '0.95rem',
            fontWeight: 700,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span>{editing ? 'Edit Tanker' : 'Create New Tanker'}</span>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#ffffff', fontSize: '1.1rem', cursor: 'pointer' }}
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ padding: '1rem 1.25rem 1.25rem' }}>
          {error && (
            <div style={{ backgroundColor: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', borderRadius: 6, padding: '8px 12px', fontSize: '0.85rem', marginBottom: '1rem' }}>
              {error}
            </div>
          )}

          <div className="tanker-form-grid" style={{ display: 'grid', gridTemplateColumns: '170px 1fr', rowGap: '0.75rem', alignItems: 'center' }}>
            <label style={labelStyle}>Vehicle No</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="text"
                required
                disabled={editing}
                value={vehicleNo}
                onChange={(e) => setVehicleNo(e.target.value.toUpperCase())}
                placeholder="e.g. TN33BM0642"
                style={inputStyle}
              />
              <span style={{ color: '#ef4444', fontWeight: 700 }}>*</span>
            </div>

            <label style={labelStyle}>Type</label>
            <div>
              <select
                value={ownershipType}
                onChange={(e) => setOwnershipType(e.target.value as (typeof OWNERSHIP_TYPES)[number])}
                style={{ ...inputStyle, width: '160px' }}
              >
                {OWNERSHIP_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>

            <label style={labelStyle}>Contractor</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="text"
                required
                value={contractor}
                onChange={(e) => setContractor(e.target.value)}
                style={inputStyle}
              />
              <span style={{ color: '#ef4444', fontWeight: 700 }}>*</span>
            </div>

            <label style={labelStyle}>From Date</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="date"
                required
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                style={{ ...inputStyle, width: '170px' }}
              />
              <span style={{ color: '#ef4444', fontWeight: 700 }}>*</span>
            </div>

            <label style={labelStyle}>Vehicle Type</label>
            <div>
              <select
                value={vehicleType}
                onChange={(e) => setVehicleType(e.target.value as '' | 'Registered' | 'Unregistered')}
                style={{ ...inputStyle, width: '190px' }}
              >
                <option value="">SELECT</option>
                {VEHICLE_TYPES.map((vt) => (
                  <option key={vt} value={vt}>{vt}</option>
                ))}
              </select>
            </div>

            <label style={labelStyle}>Vehicle Capacity(Kgs)</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <select
                required
                value={vehicleCapacityKg}
                onChange={(e) => setVehicleCapacityKg(e.target.value)}
                style={{ ...inputStyle, width: '140px' }}
              >
                <option value="">Select</option>
                {vehicleCapacityKg && !(VEHICLE_CAPACITIES_KG as readonly number[]).includes(Number(vehicleCapacityKg)) && <option value={vehicleCapacityKg}>{vehicleCapacityKg}</option>}
                {VEHICLE_CAPACITIES_KG.map((cap) => (
                  <option key={cap} value={cap}>{cap}</option>
                ))}
              </select>
              <span style={{ color: '#ef4444', fontWeight: 700 }}>*</span>
            </div>

            <label style={labelStyle}>No.of Cells</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <select
                required
                value={numberOfCells}
                onChange={(e) => setNumberOfCells(e.target.value)}
                style={{ ...inputStyle, width: '120px' }}
              >
                <option value="">Select</option>
                {CELL_COUNTS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
              <span style={{ color: '#ef4444', fontWeight: 700 }}>*</span>
            </div>

            <label style={labelStyle}>UNION</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <input
                type="text"
                required
                value={unionName}
                onChange={(e) => setUnionName(e.target.value)}
                style={inputStyle}
              />
              <span style={{ color: '#ef4444', fontWeight: 700 }}>*</span>
            </div>

            <label style={labelStyle}>Destination</label>
            <div>
              <SearchSelect
                value={String(destinationId ?? '')}
                onChange={setDestinationId}
                style={{ width: 250 }}
                placeholder={destinations.length === 0 ? 'No destinations set up' : 'Select destination…'}
                options={toOptions(destinations, (d) => String(d.id), (d) => `${d.code} – ${d.name}`, 'Select destination…')}
              />
            </div>

            <label style={labelStyle}>Contract Period</label>
            <div>
              <input
                type="text"
                value={contractPeriod}
                onChange={(e) => setContractPeriod(e.target.value)}
                style={{ ...inputStyle, width: '250px' }}
              />
            </div>

            <div />
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '0.4rem' }}>
              <button
                type="submit"
                disabled={submitting}
                style={{
                  backgroundColor: '#70b423',
                  color: '#ffffff',
                  border: 'none',
                  borderRadius: '4px',
                  padding: '7px 18px',
                  fontWeight: 700,
                  fontSize: '0.88rem',
                  cursor: submitting ? 'not-allowed' : 'pointer',
                  opacity: submitting ? 0.7 : 1,
                }}
              >
                {submitting ? 'Saving…' : editing ? 'Save' : 'Create'}
              </button>
              <button type="button" className="btn-secondary btn-sm" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
            </div>
          </div>
        </form>
    </MotionModal>
  );
}
