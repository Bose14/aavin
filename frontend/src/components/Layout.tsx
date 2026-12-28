import { Fragment, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { queryClient } from '../lib/queryClient';
import { useReportConfig } from '../lib/useReportConfig';
import { scale } from '../lib/scale';
import { useTranslation } from '../context/LanguageContext';
import type { TranslationKey } from '../i18n/translations';
import { useSuperAdmin } from '../lib/useSuperAdmin';
import { getViewedDairy, openDairy } from '../lib/viewDairy';
import { isFeatureEnabled } from '../lib/unitFeatures';
import type { UnitFeatureKey } from '../lib/unitFeatures';
import aavinLogo from '../assets/aavin-logo.png';

interface NavItem {
  to: string;
  labelKey?: TranslationKey;
  fallbackLabel: string;
  feature?: UnitFeatureKey;
  /** Left out of the phone menu. */
  desktopOnly?: boolean;
  children?: NavItem[];
}

const adminNav: NavItem[] = [
  { to: '/admin/tanker', labelKey: 'navTankerRecords', fallbackLabel: 'Tanker Records', feature: 'tanker_flow' },
  {
    to: '/admin/bmcs', labelKey: 'navUnits', fallbackLabel: 'BMC', feature: 'bmc_portal',
    children: [
      { to: '/admin/bmcs', labelKey: 'navUnits', fallbackLabel: 'BMCs' },
      { to: '/admin/bmc-abstract', labelKey: 'navBmcAbstract', fallbackLabel: 'BMC Abstract Report' },
      { to: '/admin/bmc-detail', labelKey: 'navBmcDetail', fallbackLabel: 'Detailed BMC Report' },
      { to: '/admin/bmc-receipts', labelKey: 'navBmcReceipts', fallbackLabel: 'BMC Receipts' },
      { to: '/admin/bmc-dmr', labelKey: 'navBmcDmr', fallbackLabel: 'BMC DMR Loss Report' },
      { to: '/admin/bmc-utilisation', labelKey: 'navBmcUtilisation', fallbackLabel: 'BMC Utilisation Report' },
    ],
  },
  {
    to: '/admin/operations',
    labelKey: 'navPlantOperations',
    fallbackLabel: 'Plant Operations',
    feature: 'tanker_flow',
    children: [
      { to: '/gate', labelKey: 'navMilkReceiptEntry', fallbackLabel: 'BMC Tanker Loading & Seal Entry' },
      { to: '/gate/gross-weight', labelKey: 'navGrossWeightEntry', fallbackLabel: 'Gross Weighment' },
      { to: '/qc', labelKey: 'navQcInspection', fallbackLabel: 'QC Sampling & Testing' },
      { to: '/unloading', labelKey: 'navUnloadingQueue', fallbackLabel: 'Milk Unloading / Reception' },
      { to: '/qc/cip', labelKey: 'navCipSanitization', fallbackLabel: 'CIP - Cleaning In Place' },
      { to: '/gate/tare-weight', labelKey: 'navTareWeightEntry', fallbackLabel: 'Tare Weighment & Net Weight Calculation' },
      { to: '/qc/gate-pass', labelKey: 'navGatePass', fallbackLabel: 'GATE PASS' },
      { to: '/gate/tanker-out', labelKey: 'navTankerOut', fallbackLabel: 'Security Gate Outward' },
    ],
  },
  {
    to: '/admin/transfers', labelKey: 'navTransfers', fallbackLabel: 'Transfer to Other Dairy', feature: 'cc_transfers',
    children: [
      { to: '/admin/transfers', labelKey: 'navDairyDispatch', fallbackLabel: 'Dairy to Metro / Union Dispatch' },
      { to: '/admin/transfers/bmc-direct', labelKey: 'navBmcDirect', fallbackLabel: 'BMCs to Other Union Dispatch' },
      { to: '/admin/transfers/acknowledgement', labelKey: 'navTransferAck', fallbackLabel: 'Acknowledgement' },
    ],
  },
  {
    to: '/admin/reports',
    labelKey: 'navReports',
    fallbackLabel: 'REPORTS',
    feature: 'milk_ack_reports',
    children: [
      { to: '/admin/milk-ack', labelKey: 'navMilkAckReport', fallbackLabel: 'Tanker Milk Acknowledgement' },
      { to: '/admin/dmr-report', labelKey: 'navDmrReport', fallbackLabel: 'DMR Report' },
      { to: '/admin/qq-report', labelKey: 'navQqReport', fallbackLabel: 'Q & Q Report' },
      { to: '/admin/procurement-report', labelKey: 'navProcurementReport', fallbackLabel: 'Daily Milk Procurement – Average' },
      { to: '/admin/reports/ack', labelKey: 'navMilkAckAnalytical', fallbackLabel: 'Milk ACK (Analytical) Report' },
      { to: '/admin/reports/recon', labelKey: 'navReconReport', fallbackLabel: 'Reconciliation Report' },
    ],
  },
  { to: '/admin/tankers', labelKey: 'navTankers', fallbackLabel: 'Tankers', feature: 'tanker_flow' },
  { to: '/admin/rs232', labelKey: 'navRs232', fallbackLabel: 'RS232 Connect', feature: 'rs232_scale' },
  { to: '/admin/plant-agent', labelKey: 'navPlantAgent', fallbackLabel: 'Plant Agent', feature: 'plant_agent' },
  { to: '/admin/norms', labelKey: 'navNorms', fallbackLabel: 'Norms' },
  { to: '/production/unit-setup', labelKey: 'navUnitSetup', fallbackLabel: 'Unit Setup', feature: 'production', desktopOnly: true },
  { to: '/admin/users', labelKey: 'navTeamsAndUsers', fallbackLabel: 'Teams & Users' },
  { to: '/admin/rates', labelKey: 'navRateChart', fallbackLabel: 'Rate Chart' },
  { to: '/admin/analytics', labelKey: 'navAnalytics', fallbackLabel: 'Analytics', feature: 'analytics' },
  { to: '/admin/settings', labelKey: 'navSettings', fallbackLabel: 'Settings' },
];

const unitNav: NavItem[] = [
  { to: '/bmc/dispatch', labelKey: 'navTankerDispatch', fallbackLabel: 'Tanker Dispatch' },
  { to: '/bmc/abstract', labelKey: 'navBmcAbstract', fallbackLabel: 'BMC Abstract Report' },
  { to: '/bmc/detail', labelKey: 'navBmcDetail', fallbackLabel: 'Detailed BMC Report' },
  { to: '/bmc/analytics', labelKey: 'navAnalytics', fallbackLabel: 'Analytics' },
];

const gateNav: NavItem[] = [
  { to: '/gate', labelKey: 'navMilkReceiptEntry', fallbackLabel: 'BMC Tanker Loading & Seal Entry' },
  { to: '/gate/gross-weight', labelKey: 'navGrossWeightEntry', fallbackLabel: 'Gross Weighment' },
  { to: '/gate/tare-weight', labelKey: 'navTareWeightEntry', fallbackLabel: 'Tare Weighment & Net Weight Calculation' },
  { to: '/gate/tanker-out', labelKey: 'navTankerOut', fallbackLabel: 'Security Gate Outward' },
  {
    to: '/gate/vehicles',
    labelKey: 'navVehicleTrips',
    fallbackLabel: 'Marketing Vehicle Entry',
    children: [
      { to: '/gate/vehicles/entry', labelKey: 'navVehicleEntry', fallbackLabel: 'Vehicle Entry' },
      { to: '/gate/vehicles/weighment', labelKey: 'navVehicleWeighment', fallbackLabel: 'Weighment (Tare / Gross)' },
      { to: '/gate/vehicles/out', labelKey: 'navVehicleOut', fallbackLabel: 'Vehicle Out' },
      { to: '/gate/vehicles', labelKey: 'navVehicleRecords', fallbackLabel: 'All Vehicle Trips' },
    ],
  },
  { to: '/gate/records', labelKey: 'navMyRecords', fallbackLabel: 'My Records' },
];

const qcNav: NavItem[] = [
  { to: '/qc', labelKey: 'navQcInspection', fallbackLabel: 'QC Sampling & Testing' },
  { to: '/qc/cip', labelKey: 'navCipSanitization', fallbackLabel: 'CIP - Cleaning In Place' },
  { to: '/qc/gate-pass', labelKey: 'navGatePass', fallbackLabel: 'GATE PASS' },
  { to: '/qc/records', labelKey: 'navMyRecords', fallbackLabel: 'My Records' },
];

// in the order of the dairy's audit register
const productionNav: NavItem[] = [
  {
    to: 'register:receipt',
    labelKey: 'navRegReceipt',
    fallbackLabel: '1. Milk Receipt Quantity',
    children: [
      { to: '/production/receipt-register', labelKey: 'navMilkReceiptRegister', fallbackLabel: 'Milk Receipt Register' },
      { to: '/production/bmc-loss', labelKey: 'navBmcLoss', fallbackLabel: 'BMC-wise Receipt & Loss' },
    ],
  },
  {
    to: '/production/vehicles',
    labelKey: 'navRegVehicles',
    fallbackLabel: '2. Marketing Vehicle Entry',
    children: [
      { to: '/production/vehicles/entry', labelKey: 'navVehicleEntry', fallbackLabel: 'Vehicle Entry' },
      { to: '/production/vehicles/weighment', labelKey: 'navVehicleWeighment', fallbackLabel: 'Weighment (Tare / Gross)' },
      { to: '/production/vehicles/loading', labelKey: 'navVehicleLoading', fallbackLabel: 'Loading / Receiving' },
      { to: '/production/vehicles/out', labelKey: 'navVehicleOut', fallbackLabel: 'Vehicle Out' },
      { to: '/production/vehicles', labelKey: 'navVehicleRecords', fallbackLabel: 'All Vehicle Trips' },
      { to: '/production/vehicles/report', labelKey: 'navVehicleReport', fallbackLabel: 'Vehicle Weighment Report' },
    ],
  },
  {
    to: 'register:batch',
    labelKey: 'navRegBatch',
    fallbackLabel: '3. Batch Preparation Chart',
    children: [
      { to: '/production/chain', labelKey: 'navProductionChain', fallbackLabel: 'Production Chain' },
      { to: '/production/separation', labelKey: 'navSeparation', fallbackLabel: 'Separation' },
      { to: '/production/process', labelKey: 'navProcessEntry', fallbackLabel: 'Process Entry' },
      { to: '/production/packing', labelKey: 'navPacking', fallbackLabel: 'Packing' },
    ],
  },
  {
    to: 'register:reports',
    labelKey: 'navRegReports',
    fallbackLabel: '4. Reports',
    children: [
      { to: '/production/stmt', labelKey: 'navStmt', fallbackLabel: 'STMT Report' },
      { to: '/production/stg', labelKey: 'navStg', fallbackLabel: 'STG Report' },
      { to: '/production/ts', labelKey: 'navTs', fallbackLabel: 'TS Report' },
      { to: '/production/prep-report', labelKey: 'navPrepReport', fallbackLabel: 'Preparation Chart Report' },
      { to: '/production/sep-act', labelKey: 'navSepAct', fallbackLabel: 'Separation ACT' },
      { to: '/production/solids', labelKey: 'navSolids', fallbackLabel: 'Total Solids Summary' },
      { to: '/production/solid-balance', labelKey: 'navSolidBalance', fallbackLabel: 'Solid Balance' },
    ],
  },
  {
    to: 'register:stock',
    labelKey: 'navRegStock',
    fallbackLabel: '5. Stock Statement',
    children: [
      { to: '/production/stock-statement/bulk', labelKey: 'navSecBulk', fallbackLabel: 'Bulk Milk Sale' },
      { to: '/production/stock-statement/sachet', labelKey: 'navSecSachet', fallbackLabel: 'Sachet Sale' },
      { to: '/production/stock-statement/conversion', labelKey: 'navSecConversion', fallbackLabel: 'Conversion' },
      { to: '/production/stock-statement/receipt', labelKey: 'navSecReceipt', fallbackLabel: 'Conversion Receipt' },
      { to: '/production/stock-statement/all', labelKey: 'navSecCombined', fallbackLabel: 'Combined Statement' },
      { to: '/production/statement', labelKey: 'navDailyStatement', fallbackLabel: 'Daily Statement' },
      { to: '/production/stock', labelKey: 'navMfgStock', fallbackLabel: 'Stock' },
      { to: '/production/delite-ledger', labelKey: 'navDeliteLedger', fallbackLabel: 'Daily Ledger' },
      { to: '/production/milk-rec', labelKey: 'navMilkRec', fallbackLabel: 'Milk Disposal Account' },
      { to: '/production/day-close', labelKey: 'navDayClose', fallbackLabel: 'Day Close' },
    ],
  },
  {
    to: 'register:products',
    labelKey: 'navRegProducts',
    fallbackLabel: '6. Products Stock Statement',
    children: [
      { to: '/production/product-statement/curd', labelKey: 'navSecCurd', fallbackLabel: 'Curd Production and Sale' },
      { to: '/production/product-statement/cup_curd', labelKey: 'navSecCupCurd', fallbackLabel: 'Cup Curd Production and Sale' },
      { to: '/production/product-statement/curd_packing', labelKey: 'navSecCurdPack', fallbackLabel: 'Curd Packing Material' },
      { to: '/production/product-statement/khoa', labelKey: 'navSecKhoa', fallbackLabel: 'Khoa Production and Sale' },
      { to: '/production/product-statement/khoa_packing', labelKey: 'navSecKhoaPack', fallbackLabel: 'Khoa Packing Material' },
      { to: '/production/product-statement/butter', labelKey: 'navSecButter', fallbackLabel: 'Butter Production and Sale' },
      { to: '/production/product-statement/butter_packing', labelKey: 'navSecButterPack', fallbackLabel: 'Butter Packing Material' },
      { to: '/production/ledger', labelKey: 'navProductLedgers', fallbackLabel: 'Product Ledgers' },
      { to: '/production/products', labelKey: 'navProducts', fallbackLabel: 'Products' },
    ],
  },
  { to: '/production/registers/consumables', labelKey: 'navRegConsumables', fallbackLabel: '7. Daily Consumables' },
  { to: '/production/unit-setup', labelKey: 'navRegNorms', fallbackLabel: '8. Loss Norms & Unit Setup' },
  { to: '/production/registers/crates', labelKey: 'navRegCrates', fallbackLabel: '9. Curd Crate Account & Penalty' },
  { to: '/production/audit', labelKey: 'navRegFinalAudit', fallbackLabel: '10. Final Audit Report' },
];

const unloadingNav: NavItem[] = [
  { to: '/unloading', labelKey: 'navUnloadingQueue', fallbackLabel: 'Milk Unloading / Reception' },
  { to: '/unloading/records', labelKey: 'navMyRecords', fallbackLabel: 'My Records' },
];

export default function Layout({ children }: { children: ReactNode }) {
  const { profile, signOut } = useAuth();
  const { lang, setLang, t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  // The weighing indicator connects by itself (saved unit settings, port already allowed on this PC).
  const profileId = profile?.id;
  useEffect(() => { if (profileId) void scale.start(); }, [profileId]);

  const [drawerOpen, setDrawerOpen] = useState(false);
  // Refresh: drop the cached lists and build the page again, so everything is read from the server without a reload.
  const [refreshCount, setRefreshCount] = useState(0);
  const refreshPage = () => { queryClient.clear(); setRefreshCount((n) => n + 1); };
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const userRole = (profile?.role || '').toLowerCase();
  // reports the dairy switched off in Unit Setup leave the production menu
  const { off: offReports } = useReportConfig(userRole === 'production');
  const baseNav = userRole === 'admin' ? adminNav
    : userRole === 'gate' ? gateNav
    : userRole === 'qc' ? qcNav
    : userRole === 'unloading' ? unloadingNav
    : userRole === 'production' ? productionNav
    : unitNav;
  const { me: superAdmin, dairies } = useSuperAdmin(userRole === 'admin');
  const viewed = userRole === 'admin' ? getViewedDairy() : null;
  // a super admin runs no dairy: its own menu is the overview + controls; a dairy's menus appear only while one is open
  const superNavs: NavItem[] = [
    { to: '/admin/super', fallbackLabel: 'Super Admin' },
    { to: '/admin/super/units', fallbackLabel: 'Unit Controls' },
    { to: '/admin/super/users', fallbackLabel: 'Login Directory' },
    { to: '/admin/super/audit', fallbackLabel: 'Audit Log' },
  ];
  const superRoutes = superNavs.map((s) => s.to);
  const fullNav: NavItem[] = superAdmin ? [...superNavs, ...(viewed ? baseNav : [])] : baseNav;
  const atHome = !!superAdmin && !viewed;
  useEffect(() => {
    if (atHome && !superRoutes.includes(location.pathname)) navigate('/admin/super', { replace: true });
  }, [atHome, location.pathname, navigate]);
  const chooseDairy = (id: string) => {
    const dairy = dairies.find((d) => String(d.id) === id);
    if (dairy) openDairy({ id, name: dairy.name });
    else openDairy(null, '/admin/super');
  };
  const nav = fullNav
    .filter((item) => !offReports.has(item.to) && (superAdmin || !item.feature || isFeatureEnabled(profile?.unit_features, item.feature)))
    .map((item) => (item.children ? { ...item, children: item.children.filter((c) => !offReports.has(c.to) && (superAdmin || !c.feature || isFeatureEnabled(profile?.unit_features, c.feature))) } : item));

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };


  const unitLabel = profile?.bmcs ? `${profile.bmcs.name} · ${profile.bmcs.bmc_code}` : null;

  return (
    <div className="layout">
      <header className="mobile-topbar">
        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Open menu"
          onClick={() => setDrawerOpen(o => !o)}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
        </button>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <img
            src={aavinLogo}
            alt="Aavin"
            className="brand-logo"
            style={{ height: '30px', width: 'auto', objectFit: 'contain' }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          {!online && <span className="status-pill amber" style={{ fontSize: '0.72rem', padding: '0.15rem 0.5rem' }}>{t('offline')}</span>}
          <div className="lang-toggle" role="group" aria-label="Language">
            <button type="button" className={`lang-btn ${lang === 'en' ? 'active' : ''}`} onClick={() => setLang('en')}>EN</button>
            <button type="button" className={`lang-btn ${lang === 'ta' ? 'active' : ''}`} onClick={() => setLang('ta')}>தமிழ்</button>
          </div>
        </div>
      </header>

      {drawerOpen && <div className="sidebar-backdrop" onClick={() => setDrawerOpen(false)} />}

      <aside className={`sidebar ${drawerOpen ? 'open' : ''}`}>
        <div className="sidebar-brand" style={{ justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center' }}>
            <img
              src={aavinLogo}
              alt="Aavin"
              className="brand-logo"
              style={{ height: '36px', width: 'auto', objectFit: 'contain' }}
            />
          </div>
          <div className="lang-toggle" role="group" aria-label="Language">
            <button type="button" className={`lang-btn ${lang === 'en' ? 'active' : ''}`} onClick={() => setLang('en')}>EN</button>
            <button type="button" className={`lang-btn ${lang === 'ta' ? 'active' : ''}`} onClick={() => setLang('ta')}>தமிழ்</button>
          </div>
        </div>

        {superAdmin && (
          <label className="rf-field sidebar-dairy">
            Dairy
            <select className="rf-input" value={viewed?.id ?? ''} onChange={(e) => chooseDairy(e.target.value)}>
              <option value="">All dairies</option>
              {dairies.map((d) => <option key={d.id} value={String(d.id)}>{d.name}</option>)}
            </select>
          </label>
        )}

        <nav className="sidebar-nav">
          {nav.map(item => {
            const label = item.labelKey ? t(item.labelKey) : item.fallbackLabel;
            if (!item.children) {
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end
                  onClick={() => setDrawerOpen(false)}
                  className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}${item.desktopOnly ? ' nav-desktop-only' : ''}`}
                >
                  {label}
                </NavLink>
              );
            }
            const childActive = item.children.some(c => location.pathname === c.to);
            const open = openGroups[item.to] ?? childActive;
            return (
              <div key={item.to} className="nav-group">
                <button
                  type="button"
                  className={`nav-item nav-group-head ${childActive ? 'active-parent' : ''}`}
                  aria-expanded={open}
                  onClick={() => setOpenGroups(g => ({ ...g, [item.to]: !open }))}
                >
                  <span>{label}</span>
                  <span className={`nav-chevron ${open ? 'open' : ''}`} aria-hidden="true">⌃</span>
                </button>
                {open && (
                  <div className="nav-sub">
                    {item.children.map(c => (
                      <NavLink
                        key={c.to}
                        to={c.to}
                        end
                        onClick={() => setDrawerOpen(false)}
                        className={({ isActive }) => `nav-item nav-sub-item ${isActive ? 'active' : ''}`}
                      >
                        {c.labelKey ? t(c.labelKey) : c.fallbackLabel}
                      </NavLink>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          {!online && (
            <div style={{ marginBottom: '0.65rem' }}><span className="status-pill amber">{t('offline')}</span></div>
          )}

          <div className="user-pill">
            <span className="user-name">{profile?.full_name ?? 'User'}</span>
            <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.2rem' }}>
              <span className={`role-badge ${profile?.role}`}>{superAdmin ? 'super admin' : profile?.role}</span>
              {profile?.sub_role && (
                <span className="status-pill indigo" style={{ fontSize: '0.68rem', padding: '0.1rem 0.45rem' }}>
                  {profile.sub_role}
                </span>
              )}
            </div>
            {unitLabel && <span className="user-dairy-unit">{unitLabel}</span>}
            {!atHome && profile?.dairy_units?.name && (
              <span className="user-dairy-unit">{profile.dairy_units.name} {lang === 'ta' ? 'பால் பண்ணை' : 'Dairy Unit'}</span>
            )}
          </div>
          <button onClick={handleSignOut} className="btn-signout">{t('signOut')}</button>
        </div>
      </aside>

      <main className="main-content">
        <div className="page-tools">
          <button type="button" className="btn-secondary btn-sm" onClick={refreshPage}>↻ {lang === 'ta' ? 'புதுப்பி' : 'Refresh'}</button>
        </div>
        {profile?.unit_announcement && (
          <div className="alert" style={{ background: '#eff6ff', borderColor: '#bfdbfe', color: '#1e3a8a', marginBottom: '0.75rem' }} role="status">
            <span><strong>Announcement:</strong> {profile.unit_announcement}</span>
          </div>
        )}
        {viewed && (
          <div className="alert view-banner" role="status">
            <span>Viewing <strong>{viewed.name}</strong> — view only. Changes are not saved.</span>
            <button type="button" className="btn-secondary btn-sm" onClick={() => openDairy(null, '/admin/super')}>All dairies</button>
          </div>
        )}
        <div className="main-content-body"><Fragment key={refreshCount}>{children}</Fragment></div>
        <footer className="app-footer">
          Designed and Developed by <strong>Azhizen Solutions (OPC) Private Limited</strong> . &copy; All Rights Reserved.
        </footer>
      </main>
    </div>
  );
}
