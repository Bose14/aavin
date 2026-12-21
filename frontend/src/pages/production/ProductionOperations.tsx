import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../../lib/api';
import { Page, PageHeader } from '../../components/PageLayout';
import { useTranslation } from '../../context/LanguageContext';

interface Tile { to: string; title: string; hint: string; count?: string }

const open = (rows: Array<{ status: string }>, ...statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).length;

/** Every production step as its own entry (any product with a preparation template). Nothing here waits for another step; each form checks only what its own numbers need. */
export default function ProductionOperations() {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const navigate = useNavigate();
  const [counts, setCounts] = useState<Record<string, string>>({});
  useEffect(() => {
    (async () => {
      const get = async <T,>(url: string): Promise<T[]> => { try { return (await api.get<T[]>(url)).data; } catch { return []; } };
      const [req, charts, batches, packing, trips] = await Promise.all([
        get<{ status: string }>('/mfg/requests'), get<{ status: string }>('/mfg/charts'), get<{ status: string }>('/mfg/batches'), get<{ status: string }>('/mfg/packing'), get<{ stage: string; status?: string }>('/vehicle-trips?open=1'),
      ]);
      setCounts({
        chain: `${open(req, 'requested', 'acknowledged')} requests, ${open(charts, 'draft', 'submitted', 'approved', 'issued')} charts, ${open(batches, 'open')} batches open`,
        packing: `${open(packing, 'open')} not posted`,
        vehicles: `${trips.length} inside`,
      });
    })();
  }, []);
  const tiles: Tile[] = [
    { to: '/production/chain', title: ta ? 'உற்பத்தி வரிசை' : 'Production Chain', hint: ta ? 'கோரிக்கை, அட்டவணை, தொகுப்பு, இருப்பில் சேர்த்தல்' : 'Request, chart, batch and add to stock', count: counts.chain },
    { to: '/production/packing', title: ta ? 'பேக்கிங்' : 'Packing', hint: ta ? 'பைகள், வெடிப்பு, ஃபிலிம் மற்றும் கிரேட்கள்' : 'Pouches, burst, film and crates', count: counts.packing },
    { to: '/production/separation', title: ta ? 'பிரித்தல்' : 'Separation', hint: ta ? 'முழு பால் → ஸ்கிம் பால் மற்றும் கிரீம்' : 'Whole milk to skim milk and cream' },
    { to: '/production/vehicles', title: ta ? 'வாகனப் பயணங்கள்' : 'Vehicle Trips', hint: ta ? 'அனுப்புதல் மற்றும் கொள்முதல், எடை அளவீடு' : 'Dispatch and purchase vehicles with weighment', count: counts.vehicles },
    { to: '/production/stock', title: ta ? 'இருப்பு' : 'Stock', hint: ta ? 'ஒவ்வொரு பொருளின் அளவு, கொழுப்பு மற்றும் SNF' : 'Quantity, fat and SNF of every product' },
    { to: '/production/delite-ledger', title: ta ? 'தினசரி பேரேடு' : 'Daily Ledger', hint: ta ? 'எந்த தேதிக்கும் தொடக்க, இயக்க, இறுதி இருப்பு' : 'Opening, movements and closing for any date' },
    { to: '/production/day-close', title: ta ? 'நாள் முடிவு' : 'Day Close', hint: ta ? 'நேரடி எண்ணிக்கை மற்றும் இருப்பு' : 'Physical count and stock' },
  ];
  return (
    <Page>
      <PageHeader title={ta ? 'செயல்பாடுகள்' : 'Operations'} subtitle={ta ? 'எந்தப் படியையும் எப்போது வேண்டுமானாலும் திறக்கவும். ஒவ்வொன்றும் தனிப் பதிவு.' : 'Open any step at any time. Each one is a separate entry.'} />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 12 }}>
        {tiles.map((t) => (
          <button key={t.to} className="card" onClick={() => navigate(t.to)} style={{ textAlign: 'left', padding: 16, cursor: 'pointer', border: '1px solid var(--border)', background: '#fff', borderRadius: 10 }}>
            <div style={{ fontWeight: 700, fontSize: '1rem' }}>{t.title}</div>
            <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: 4 }}>{t.hint}</div>
            {t.count && <div style={{ marginTop: 10, fontSize: '0.85rem', fontWeight: 600, color: '#4338ca' }}>{t.count}</div>}
          </button>
        ))}
      </div>
    </Page>
  );
}
