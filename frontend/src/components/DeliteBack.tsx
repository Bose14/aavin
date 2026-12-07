import { Link } from 'react-router-dom';
import { useTranslation } from '../context/LanguageContext';

/** Small link back to the Operations list, shown at the top of every operation step. */
export function DeliteBack() {
  const { lang } = useTranslation();
  return <div style={{ marginBottom: 8, fontSize: '0.85rem' }}><Link to="/production/delite">← {lang === 'ta' ? 'செயல்பாடுகள்' : 'Operations'}</Link></div>;
}
