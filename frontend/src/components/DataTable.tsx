import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useTranslation } from '../context/LanguageContext';
import { PageLoader } from './LoadingSpinner';

export interface DataColumn<T> {
  key: string;
  header: ReactNode;
  sortValue?: (row: T) => string | number;
  searchValue?: (row: T) => string;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  /** Net total (all rows). Shown in the totals row when showTotalsRow is on. */
  footerCell?: ReactNode;
  /** Total of the rows on the current page. When any column sets it, a Page Total row is shown above the Net Total row. */
  pageFooterCell?: (pageRows: ReadonlyArray<T>) => ReactNode;
}

export interface TableFilter {
  key: string;
  label: string;
  type: 'select' | 'date' | 'month' | 'text' | 'checkbox';
  value: string;
  onChange: (value: string) => void;
  /** select: the choices (the first one is usually the "All" option). */
  options?: ReadonlyArray<{ value: string; label: string }>;
  placeholder?: string;
  min?: string;
  max?: string;
  disabled?: boolean;
  hidden?: boolean;
}

export interface DataTableProps<T> {
  /** Filter bar shown above the table, in the common style. Values live in the page (controlled). */
  filters?: ReadonlyArray<TableFilter>;
  /** Extra controls on the right of the filter bar (export buttons, etc.). */
  filterActions?: ReactNode;
  /** When given, a "Clear filters" button appears once any filter differs from its default. */
  onClearFilters?: () => void;
  filtersActive?: boolean;
  /** Keep the filter bar on one line (it scrolls sideways on narrow screens). */
  singleLine?: boolean;
  rows: ReadonlyArray<T>;
  columns: ReadonlyArray<DataColumn<T>>;
  getRowKey: (row: T) => string;
  getRowClassName?: (row: T) => string;
  searchPlaceholder?: string;
  searchable?: boolean;
  pageSize?: number;
  emptyMessage?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
  showTotalsRow?: boolean;
  onRowClick?: (row: T) => void;
  /** Rows-per-page choices in the Show selector. */
  pageSizeOptions?: ReadonlyArray<number>;
  /** When true, displays the centered page loading animation instead of an empty table. */
  loading?: boolean;
  /** false: every row on one page, no pager (statements that mirror an Excel sheet). Default true. */
  paginate?: boolean;
  /** Grouped header: a top row over the columns, in order (spans add up to the number of columns). An empty label leaves those columns ungrouped (their header spans both rows). */
  headerGroups?: ReadonlyArray<{ label: ReactNode; span: number }>;
  /** Keep the table (scrolled sideways) on phones instead of turning rows into cards. */
  tableOnMobile?: boolean;
  /** Tighter rows and a smaller font for wide statements. */
  dense?: boolean;
  /** Extra content shown under a row (e.g. an expanded breakdown). Return null for none. */
  renderDetail?: (row: T) => ReactNode;
}

export function DataTable<T>({
  filters,
  filterActions,
  onClearFilters,
  filtersActive = false,
  singleLine = false,
  rows,
  columns,
  getRowKey,
  getRowClassName,
  searchPlaceholder,
  searchable = true,
  pageSize: initialPageSize = 15,
  emptyMessage,
  emptyActionLabel,
  onEmptyAction,
  showTotalsRow = false,
  onRowClick,
  pageSizeOptions = [15, 25, 50, 100],
  loading = false,
  paginate = true,
  headerGroups,
  dense = false,
  tableOnMobile = false,
  renderDetail,
}: DataTableProps<T>) {
  const { t, lang } = useTranslation();
  const ta = lang === 'ta';
  const [search, setSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const sizeChoices = useMemo(
    () => Array.from(new Set([...pageSizeOptions, initialPageSize])).sort((a, b) => a - b),
    [pageSizeOptions, initialPageSize],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [...rows];
    return rows.filter(row =>
      columns.some(col => {
        if (col.searchValue) return col.searchValue(row).toLowerCase().includes(q);
        if (col.sortValue) return String(col.sortValue(row)).toLowerCase().includes(q);
        return false;
      }),
    );
  }, [rows, columns, search]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const col = columns.find(c => c.key === sortKey);
    if (!col?.sortValue) return filtered;
    const getVal = col.sortValue;
    return [...filtered].sort((a, b) => {
      const av = getVal(a);
      const bv = getVal(b);
      let cmp = 0;
      if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
      else cmp = String(av).localeCompare(String(bv));
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [filtered, columns, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const pageRows = paginate ? sorted.slice(startIdx, startIdx + pageSize) : sorted;

  const toggleSort = (key: string) => {
    setPage(1);
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  const hasPageTotals = columns.some(c => Boolean(c.pageFooterCell));

  const renderTh = (col: DataColumn<T>, rowSpan?: number) => {
    const isSortable = Boolean(col.sortValue);
    const isActive = sortKey === col.key;
    return (
      <th
        key={col.key}
        rowSpan={rowSpan}
        style={{ textAlign: col.align ?? 'left' }}
        className={isSortable ? 'sortable-th' : undefined}
        onClick={isSortable ? () => toggleSort(col.key) : undefined}
      >
        <span className="th-inner">
          {col.header}
          {isSortable && (
            <span className="sort-indicator" aria-hidden="true">
              {isActive ? (sortDir === 'asc' ? ' ▲' : ' ▼') : ' ⇅'}
            </span>
          )}
        </span>
      </th>
    );
  };

  return (
    <div className={`data-table-wrapper${paginate ? '' : ' dt-nopage'}${dense ? ' dt-dense' : ''}${tableOnMobile ? ' dt-table-mobile' : ''}`}>
      {((filters && filters.some(f => !f.hidden)) || filterActions) && (
        <div className={`dt-filters${singleLine ? ' dt-filters--single' : ''}`}>
          {(filters ?? []).filter(f => !f.hidden).map(f => (
            <label key={f.key} className="dt-filter">
              <span>{f.label}</span>
              {f.type === 'select' ? (
                <select value={f.value} disabled={f.disabled} onChange={e => { f.onChange(e.target.value); setPage(1); }}>
                  {(f.options ?? []).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              ) : f.type === 'checkbox' ? (
                <input type="checkbox" className="dt-check" checked={f.value === 'true'} disabled={f.disabled} onChange={e => { f.onChange(e.target.checked ? 'true' : ''); setPage(1); }} />
              ) : f.type === 'date' || f.type === 'month' ? (
                <input type={f.type} value={f.value} min={f.min} max={f.max} disabled={f.disabled} onChange={e => { f.onChange(e.target.value); setPage(1); }} />
              ) : (
                <input type="search" value={f.value} placeholder={f.placeholder} disabled={f.disabled} onChange={e => { f.onChange(e.target.value); setPage(1); }} />
              )}
            </label>
          ))}
          {onClearFilters && filtersActive && (
            <button type="button" className="btn-secondary btn-sm" onClick={() => { onClearFilters(); setPage(1); }}>✕ Clear filters</button>
          )}
          {filterActions && <div className="dt-filter-actions">{filterActions}</div>}
        </div>
      )}
      {searchable && (
        <div className="table-toolbar">
          <input
            type="search"
            className="table-search-input"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder ?? t('search')}
            aria-label={searchPlaceholder ?? t('search')}
          />
          <span className="table-count-label">
            {sorted.length} {sorted.length === 1 ? 'record' : 'records'}
          </span>
        </div>
      )}

      {loading ? (
        <PageLoader />
      ) : (
        <>
          {/* Desktop / Tablet sticky table */}
      <div className="table-scroll-container desktop-table-wrap">
        <table className="data-table sticky-header motion-table">
          <thead>
            {headerGroups && (
              <tr>
                {(() => {
                  let at = 0;
                  return headerGroups.map((g, gi) => {
                    const cols = columns.slice(at, at + g.span);
                    at += g.span;
                    if (g.label === '' || g.label == null) return cols.map(col => renderTh(col, 2));
                    return <th key={`g${gi}`} colSpan={g.span} style={{ textAlign: 'center' }}>{g.label}</th>;
                  });
                })()}
              </tr>
            )}
            <tr>
              {(() => {
                if (!headerGroups) return columns.map(col => renderTh(col));
                let at = 0;
                return headerGroups.flatMap(g => {
                  const cols = columns.slice(at, at + g.span);
                  at += g.span;
                  return g.label === '' || g.label == null ? [] : cols.map(col => renderTh(col));
                });
              })()}
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="empty">
                  <div className="empty-state-box">
                    <p>{emptyMessage ?? t('noDataAddFirst')}</p>
                    {emptyActionLabel && onEmptyAction && (
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ width: 'auto' }}
                        onClick={onEmptyAction}
                      >
                        {emptyActionLabel}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              pageRows.map(row => {
                const detail = renderDetail ? renderDetail(row) : null;
                return (
                  <Fragment key={getRowKey(row)}>
                    <tr
                      className={getRowClassName ? getRowClassName(row) : undefined}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      style={{ cursor: onRowClick ? 'pointer' : undefined }}
                    >
                      {columns.map(col => (
                        <td key={col.key} style={{ textAlign: col.align ?? 'left' }}>
                          {col.render(row)}
                        </td>
                      ))}
                    </tr>
                    {detail != null && <tr className="dt-detail"><td colSpan={columns.length}>{detail}</td></tr>}
                  </Fragment>
                );
              })
            )}
          </tbody>
          {showTotalsRow && sorted.length > 0 && (
            <tfoot>
              {hasPageTotals && (
                <tr className="totals-row">
                  {columns.map((col, idx) => (
                    <td key={col.key} style={{ textAlign: col.align ?? 'left' }}>
                      {col.pageFooterCell ? col.pageFooterCell(pageRows) : (idx === 0 ? <strong>{ta ? 'பக்க மொத்தம்' : 'Page Total'}</strong> : '')}
                    </td>
                  ))}
                </tr>
              )}
              <tr className="totals-row">
                {columns.map((col, idx) => (
                  <td key={col.key} style={{ textAlign: col.align ?? 'left' }}>
                    {col.footerCell ?? (idx === 0 ? <strong>{ta ? (hasPageTotals ? 'நிகர மொத்தம்' : 'மொத்தம்') : (hasPageTotals ? 'Net Total' : 'Total')}</strong> : '')}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Mobile card list (shown <= 720px for zero horizontal scroll) */}
      <div className="mobile-cards-list">
        {pageRows.length === 0 ? (
          <div className="empty-state-box">
            <p>{emptyMessage ?? t('noDataAddFirst')}</p>
            {emptyActionLabel && onEmptyAction && (
              <button
                type="button"
                className="btn-primary"
                style={{ width: 'auto' }}
                onClick={onEmptyAction}
              >
                {emptyActionLabel}
              </button>
            )}
          </div>
        ) : (
          <>
            {pageRows.map(row => {
              const rowClass = getRowClassName ? getRowClassName(row) : '';
              const detailCols = columns.filter(c => c.key !== 'actions');
              const actionCol = columns.find(c => c.key === 'actions');
              return (
                <div
                  key={getRowKey(row)}
                  className={`mobile-record-card ${rowClass}`.trim()}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  style={{ cursor: onRowClick ? 'pointer' : undefined }}
                >
                  <div className="mobile-record-grid">
                    {detailCols.map(col => (
                      <div key={col.key} className="mobile-record-field">
                        <span className="mobile-field-label">{col.header}</span>
                        <div className="mobile-field-val">{col.render(row)}</div>
                      </div>
                    ))}
                  </div>
                  {actionCol && (
                    <div className="mobile-record-actions">
                      {actionCol.render(row)}
                    </div>
                  )}
                  {renderDetail?.(row)}
                </div>
              );
            })}
            {showTotalsRow && sorted.length > 0 && (
              <div className="mobile-record-card mobile-totals-card">
                <div className="mobile-record-grid">
                  {columns
                    .filter(col => Boolean(col.footerCell))
                    .map(col => (
                      <div key={col.key} className="mobile-record-field">
                        <span className="mobile-field-label">{col.header}</span>
                        <div className="mobile-field-val">{col.footerCell}</div>
                      </div>
                    ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {paginate && sorted.length > 0 && (
        <div className="table-pagination">
          <div className="pagination-controls">
            <button type="button" className="pager-btn pager-end" disabled={safePage <= 1} onClick={() => setPage(1)} aria-label="First page">«</button>
            <button type="button" className="pager-btn" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} aria-label="Previous page">‹</button>
            <span className="pagination-page-num pager-goto">{ta ? 'பக்கம்:' : 'Go to:'}</span>
            <input
              type="number"
              className="pager-input"
              min={1}
              max={totalPages}
              value={safePage}
              onChange={e => setPage(Math.min(totalPages, Math.max(1, Number(e.target.value) || 1)))}
              aria-label="Page number"
            />
            <span className="pagination-page-num">/ {totalPages}</span>
            <button type="button" className="pager-btn" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} aria-label="Next page">›</button>
            <button type="button" className="pager-btn pager-end" disabled={safePage >= totalPages} onClick={() => setPage(totalPages)} aria-label="Last page">»</button>
          </div>
          <label className="pager-show">
            <span>{ta ? 'காட்டு' : 'Show'}</span>
            <select value={pageSize} onChange={e => { setPageSize(Number(e.target.value)); setPage(1); }}>
              {sizeChoices.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <span className="pagination-info">
            {ta
              ? `${startIdx + 1}–${Math.min(startIdx + pageSize, sorted.length)} / ${sorted.length} பதிவுகள்`
              : `Showing ${startIdx + 1}–${Math.min(startIdx + pageSize, sorted.length)} of ${sorted.length} records`}
          </span>
        </div>
      )}
        </>
      )}
    </div>
  );
}

