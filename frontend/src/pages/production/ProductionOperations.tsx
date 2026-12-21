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
      const [req, charts, batches, packing, disp] = await Promise.all([
        get<{ status: string }>('/mfg/requests'), get<{ status: string }>('/mfg/charts'), get<{ status: string }>('/mfg/batches'), get<{ status: string }>('/mfg/packing'), get<{ status: string }>('/mfg/dispatches'),
      ]);
      setCounts({
        requests: `${open(req, 'requested', 'new', 'open', 'submitted')} waiting`,
        charts: `${open(charts, 'draft', 'submitted', 'approved')} to issue`,
        issue: `${open(charts, 'approved')} approved, ${open(charts, 'issued')} issued`,
        batches: `${open(batches, 'open')} open`,
        packing: `${open(packing, 'open')} not posted`,
        dispatch: `${open(disp, 'open')} not posted`,
      });
    })();
  }, []);
  const tiles: Tile[] = [
    { to: '/production/requests', title: ta ? 'தயாரிப்பு கோரிக்கைகள்' : 'Production Requests', hint: ta ? 'என்ன செய்ய வேண்டும் மற்றும் எவ்வளவு' : 'What is to be made and how much', count: counts.requests },
    { to: '/production/charts', title: ta ? 'தயாரிப்பு அட்டவணைகள்' : 'Preparation Charts', hint: ta ? 'அட்டவணை, ஒப்புதல், தயாரிப்புக்கு வழங்குதல்' : 'Chart, approval, issue to production', count: counts.charts },
    { to: '/production/batches', title: ta ? 'தயாரிப்பு தொகுப்புகள்' : 'Production Batches', hint: ta ? 'உண்மை அளவு, ஆய்வக சோதனை, இருப்பில் சேர்த்தல்' : 'Actuals, lab test, post to stock', count: counts.batches },
    { to: '/production/separation', title: ta ? 'பிரித்தல்' : 'Separation', hint: ta ? 'முழு பால் → ஸ்கிம் பால் மற்றும் கிரீம்' : 'Whole milk to skim milk and cream' },
    { to: '/production/packing', title: ta ? 'பேக்கிங்' : 'Packing', hint: ta ? 'பைகள், வெடிப்பு, ஃபிலிம் மற்றும் கிரேட்கள்' : 'Pouches, burst, film and crates', count: counts.packing },
    { to: '/production/dispatch', title: ta ? 'அனுப்புதல்' : 'Dispatch', hint: ta ? 'வாயில் அனுமதி மற்றும் எடை அளவீடு' : 'Gate pass and weighment', count: counts.dispatch },
    { to: '/production/stock', title: ta ? 'இருப்பு' : 'Stock', hint: ta ? 'ஒவ்வொரு பொருளின் அளவு, கொழுப்பு மற்றும் SNF' : 'Quantity, fat and SNF of every product' },
    { to: '/production/delite-ledger', title: ta ? 'தினசரி பேரேடு' : 'Daily Ledger', hint: ta ? 'எந்த தேதிக்கும் தொடக்க, இயக்க, இறுதி இருப்பு' : 'Opening, movements, closing for any date' },
    { to: '/production/day-close', title: ta ? 'நாள் முடிவு' : 'Day Close', hint: ta ? 'எந்த நேரத்திலும் நேரடி எண்ணிக்கை மற்றும் இருப்பு' : 'Physical count and balance, any time' },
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
