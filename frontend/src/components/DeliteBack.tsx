import { Link } from 'react-router-dom';

/** Small link back to the Delite Operations list, shown at the top of every Delite step. */
export function DeliteBack() {
  return <div style={{ marginBottom: 8, fontSize: '0.85rem' }}><Link to="/production/delite">← Delite Operations</Link></div>;
}
