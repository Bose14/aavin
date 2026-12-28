import { getLocalTodayIso } from '../lib/format';
import { BY_OPTIONS, yearOptions } from '../lib/useDateRange';
import type { useDateRange } from '../lib/useDateRange';
import { useTranslation } from '../context/LanguageContext';

/** Date / Month / Year chips with their inputs, for the report filter bar. */
export function DateRangeFields({ value: v }: { value: ReturnType<typeof useDateRange> }) {
  const { lang } = useTranslation();
  const ta = lang === 'ta';
  const today = getLocalTodayIso();
  return (
    <>
      {BY_OPTIONS.map(([key, en, tamil]) => (
        <button key={key} type="button" className={`rp-chip${v.by === key ? ' active' : ''}`} onClick={() => v.setBy(key)}>{ta ? tamil : en}</button>
      ))}
      {v.by === 'date' && (
        <>
          <input type="date" value={v.from} max={v.to || today} onChange={(e) => v.setFrom(e.target.value)} className="rf-input" aria-label={ta ? 'தொடக்கம்' : 'From'} />
          <input type="date" value={v.to} min={v.from} max={today} onChange={(e) => v.setTo(e.target.value)} className="rf-input" aria-label={ta ? 'முடிவு' : 'To'} />
        </>
      )}
      {v.by === 'month' && <input type="month" value={v.month} max={today.slice(0, 7)} onChange={(e) => e.target.value && v.setMonth(e.target.value)} className="rf-input" aria-label={ta ? 'மாதம்' : 'Month'} />}
      {v.by === 'year' && (
        <select value={v.year} onChange={(e) => v.setYear(e.target.value)} className="rf-input" aria-label={ta ? 'ஆண்டு' : 'Year'}>
          {yearOptions().map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      )}
    </>
  );
}
