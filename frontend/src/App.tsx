import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { supabase } from './supabase';
import { AuthProvider } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/Layout';
import FormBehavior from './components/FormBehavior';

import Login from './pages/Login';
import ChangePassword from './pages/ChangePassword';

import AdminDashboard from './pages/admin/AdminDashboard';
import AdminBmcs from './pages/admin/AdminBmcs';
import AdminTeams from './pages/admin/AdminTeams';
import AdminUsers from './pages/admin/AdminUsers';
import AdminTankerRecords from './pages/admin/AdminTankerRecords';
import AdminReports from './pages/admin/AdminReports';
import AdminTankers from './pages/admin/AdminTankers';
import AdminRateChart from './pages/admin/AdminRateChart';
import AdminSettings from './pages/admin/AdminSettings';

import AdminBmcReceipts from './pages/admin/AdminBmcReceipts';
import AdminBmcUtilisation from './pages/admin/AdminBmcUtilisation';
import AdminSuper from './pages/admin/AdminSuper';
import AdminSuperAudit from './pages/admin/AdminSuperAudit';
import AdminSuperLogins from './pages/admin/AdminSuperLogins';
import AdminProcurementReport from './pages/admin/AdminProcurementReport';
import AdminRs232 from './pages/admin/AdminRs232';
import AdminPlantAgent from './pages/admin/AdminPlantAgent';
import AdminMilkAck from './pages/admin/AdminMilkAck';
import AdminBmcDmr from './pages/admin/AdminBmcDmr';
import AdminBmcProfitLoss from './pages/admin/AdminBmcProfitLoss';
import AdminDmrReport from './pages/admin/AdminDmrReport';
import AdminQqReport from './pages/admin/AdminQqReport';
import AdminTransfers from './pages/admin/AdminTransfers';
import AdminBmcDirect from './pages/admin/AdminBmcDirect';
import ProductionStatement from './pages/production/ProductionStatement';
import ProductionLedger from './pages/production/ProductionLedger';
import BmcAbstractReport from './pages/unit/BmcAbstractReport';
import BmcDetailReport from './pages/unit/BmcDetailReport';
import ProductionReceiptRegister from './pages/production/ProductionReceiptRegister';
import ProductionBmcLoss from './pages/production/ProductionBmcLoss';
import PrepChartEditor from './pages/production/PrepChartEditor';
import ProductionOperations from './pages/production/ProductionOperations';
import MfgPacking from './pages/production/MfgPacking';
import MfgSeparation from './pages/production/MfgSeparation';
import MfgDailyLedger from './pages/production/MfgDailyLedger';
import MfgDayClose from './pages/production/MfgDayClose';
import SolidBalance from './pages/production/SolidBalance';
import AuditReports from './pages/production/AuditReports';
import DailyRegister from './pages/production/DailyRegister';
import StockSection from './pages/production/StockSection';
import ProductSection from './pages/production/ProductSection';
import ProcessEntry from './pages/production/ProcessEntry';
import StgReport from './pages/production/StgReport';
import TsReport from './pages/production/TsReport';
import { PrepReport, SepActReport } from './pages/production/DaySheets';
import SolidsSummary from './pages/production/SolidsSummary';
import StmtReport from './pages/production/StmtReport';
import MilkRecReport from './pages/production/MilkRecReport';
import MfgStock from './pages/production/MfgStock';
import ProductionProducts from './pages/production/ProductionProducts';
import ProductionChain from './pages/production/ProductionChain';
import VehicleReport from './pages/production/VehicleReport';
import VehicleTrips from './pages/production/VehicleTrips';
import UnitSetup from './pages/production/UnitSetup';
import ReportGate from './components/ReportGate';
import ProductionBatch from './pages/production/ProductionBatch';
import AdminNorms from './pages/admin/AdminNorms';
import UnitDashboard from './pages/unit/UnitDashboard';
import BmcAnalytics from './pages/unit/BmcAnalytics';
import UnitRecords from './pages/unit/UnitRecords';

import GateOperations from './pages/plant/GateOperations';
import QCLab from './pages/plant/QCLab';
import UnloadingBay from './pages/plant/UnloadingBay';
import PlantRecords from './pages/plant/PlantRecords';

/** Never let one user's cached data survive into the next session. */
function ClearCacheOnSignOut() {
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') queryClient.clear();
    });
    return () => subscription.unsubscribe();
  }, []);
  return null;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
    <ClearCacheOnSignOut />
    <FormBehavior />
    <LanguageProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/login" replace />} />
            <Route path="/login" element={<Login />} />
            <Route
              path="/change-password"
              element={
                <ProtectedRoute allowPasswordChange>
                  <ChangePassword />
                </ProtectedRoute>
              }
            />

            {/* Production unit (also open to admin) */}
            <Route path="/production" element={<Navigate to="/production/statement" replace />} />
            <Route path="/production/statement" element={<ProtectedRoute role={['production', 'admin']}><Layout><ProductionStatement /></Layout></ProtectedRoute>} />
            <Route path="/production/ledger" element={<ProtectedRoute role={['production', 'admin']}><Layout><ProductionLedger /></Layout></ProtectedRoute>} />
            {/* Production team only (not admin) */}
            <Route path="/production/receipt-register" element={<ProtectedRoute role="production"><Layout><ProductionReceiptRegister /></Layout></ProtectedRoute>} />
            <Route path="/production/bmc-loss" element={<ProtectedRoute role="production"><Layout><ProductionBmcLoss /></Layout></ProtectedRoute>} />
            <Route path="/production/requests" element={<Navigate to="/production/chain" replace />} />
            <Route path="/production/charts" element={<Navigate to="/production/chain" replace />} />
            <Route path="/production/delite" element={<ProtectedRoute role="production"><Layout><ProductionOperations /></Layout></ProtectedRoute>} />
            <Route path="/production/packing" element={<ProtectedRoute role="production"><Layout><MfgPacking /></Layout></ProtectedRoute>} />
            <Route path="/production/separation" element={<ProtectedRoute role="production"><Layout><MfgSeparation /></Layout></ProtectedRoute>} />
            <Route path="/production/dispatch" element={<Navigate to="/production/vehicles" replace />} />
            <Route path="/production/delite-ledger" element={<ProtectedRoute role="production"><Layout><MfgDailyLedger /></Layout></ProtectedRoute>} />
            <Route path="/production/solid-balance" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/solid-balance"><SolidBalance /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/registers/:kind" element={<ProtectedRoute role="production"><Layout><DailyRegister /></Layout></ProtectedRoute>} />
            <Route path="/production/stock-statement/:part" element={<ProtectedRoute role="production"><Layout><StockSection /></Layout></ProtectedRoute>} />
            <Route path="/production/product-statement/:section" element={<ProtectedRoute role="production"><Layout><ProductSection /></Layout></ProtectedRoute>} />
            <Route path="/production/process" element={<ProtectedRoute role="production"><Layout><ProcessEntry /></Layout></ProtectedRoute>} />
            <Route path="/production/audit" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/audit"><AuditReports /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/stmt" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/stmt"><StmtReport /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/milk-rec" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/milk-rec"><MilkRecReport /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/stg" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/stg"><StgReport /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/ts" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/ts"><TsReport /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/prep-report" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/prep-report"><PrepReport /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/sep-act" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/sep-act"><SepActReport /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/solids" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/solids"><SolidsSummary /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/day-close" element={<ProtectedRoute role="production"><Layout><MfgDayClose /></Layout></ProtectedRoute>} />
            <Route path="/production/vehicles/report" element={<ProtectedRoute role="production"><Layout><ReportGate path="/production/vehicles/report"><VehicleReport /></ReportGate></Layout></ProtectedRoute>} />
            <Route path="/production/vehicles" element={<ProtectedRoute role="production"><Layout><VehicleTrips /></Layout></ProtectedRoute>} />
            <Route path="/production/vehicles/entry" element={<ProtectedRoute role="production"><Layout><VehicleTrips view="entry" /></Layout></ProtectedRoute>} />
            <Route path="/production/vehicles/weighment" element={<ProtectedRoute role="production"><Layout><VehicleTrips view="weighment" /></Layout></ProtectedRoute>} />
            <Route path="/production/vehicles/loading" element={<ProtectedRoute role="production"><Layout><VehicleTrips view="loading" /></Layout></ProtectedRoute>} />
            <Route path="/production/vehicles/out" element={<ProtectedRoute role="production"><Layout><VehicleTrips view="out" /></Layout></ProtectedRoute>} />
            <Route path="/gate/vehicles" element={<ProtectedRoute role="gate"><Layout><VehicleTrips /></Layout></ProtectedRoute>} />
            <Route path="/gate/vehicles/entry" element={<ProtectedRoute role="gate"><Layout><VehicleTrips view="entry" /></Layout></ProtectedRoute>} />
            <Route path="/gate/vehicles/weighment" element={<ProtectedRoute role="gate"><Layout><VehicleTrips view="weighment" /></Layout></ProtectedRoute>} />
            <Route path="/gate/vehicles/out" element={<ProtectedRoute role="gate"><Layout><VehicleTrips view="out" /></Layout></ProtectedRoute>} />
            <Route path="/production/unit-setup" element={<ProtectedRoute role={['production', 'admin']}><Layout><UnitSetup /></Layout></ProtectedRoute>} />
            <Route path="/production/chain" element={<ProtectedRoute role="production"><Layout><ProductionChain /></Layout></ProtectedRoute>} />
            <Route path="/production/products" element={<ProtectedRoute role="production"><Layout><ProductionProducts /></Layout></ProtectedRoute>} />
            <Route path="/production/stock" element={<ProtectedRoute role="production"><Layout><MfgStock /></Layout></ProtectedRoute>} />
            <Route path="/production/batches" element={<Navigate to="/production/chain" replace />} />
            <Route path="/production/batches/:id" element={<ProtectedRoute role="production"><Layout><ProductionBatch /></Layout></ProtectedRoute>} />
            <Route path="/production/charts/:id" element={<ProtectedRoute role="production"><Layout><PrepChartEditor /></Layout></ProtectedRoute>} />

            <Route path="/admin/transfers" element={<ProtectedRoute role="admin"><Layout><AdminTransfers /></Layout></ProtectedRoute>} />
            <Route path="/admin/transfers/acknowledgement" element={<ProtectedRoute role="admin"><Layout><AdminTransfers view="ack" /></Layout></ProtectedRoute>} />
            <Route path="/admin/transfers/bmc-direct" element={<ProtectedRoute role="admin"><Layout><AdminBmcDirect /></Layout></ProtectedRoute>} />
            <Route path="/admin/stock" element={<Navigate to="/admin/transfers" replace />} />

            {/* Admin portal */}
            <Route path="/admin" element={<Navigate to="/admin/tanker" replace />} />
            <Route path="/admin/tanker" element={<ProtectedRoute role="admin"><Layout><AdminTankerRecords /></Layout></ProtectedRoute>} />
            <Route path="/admin/bmc-abstract" element={<ProtectedRoute role="admin"><Layout><BmcAbstractReport /></Layout></ProtectedRoute>} />
            <Route path="/admin/bmc-detail" element={<ProtectedRoute role="admin"><Layout><BmcDetailReport /></Layout></ProtectedRoute>} />
            <Route path="/bmc/detail" element={<ProtectedRoute role="bmc"><Layout><BmcDetailReport /></Layout></ProtectedRoute>} />
            <Route path="/bmc/abstract" element={<ProtectedRoute role="bmc"><Layout><BmcAbstractReport /></Layout></ProtectedRoute>} />
            <Route path="/admin/dispatch" element={<Navigate to="/gate" replace />} />
            <Route path="/admin/reports" element={<ProtectedRoute role="admin"><Layout><AdminReports /></Layout></ProtectedRoute>} />
            <Route path="/admin/reports/ack" element={<ProtectedRoute role="admin"><Layout><AdminReports defaultTab="ack" /></Layout></ProtectedRoute>} />
            <Route path="/admin/reports/recon" element={<ProtectedRoute role="admin"><Layout><AdminReports defaultTab="recon" /></Layout></ProtectedRoute>} />
            <Route path="/admin/tankers" element={<ProtectedRoute role="admin"><Layout><AdminTankers /></Layout></ProtectedRoute>} />
            <Route path="/admin/rates" element={<ProtectedRoute role="admin"><Layout><AdminRateChart /></Layout></ProtectedRoute>} />
            <Route path="/admin/plant-agent" element={<ProtectedRoute role="admin"><Layout><AdminPlantAgent /></Layout></ProtectedRoute>} />
            <Route path="/admin/rs232" element={<ProtectedRoute role="admin"><Layout><AdminRs232 /></Layout></ProtectedRoute>} />
            <Route path="/admin/milk-ack" element={<ProtectedRoute role="admin"><Layout><AdminMilkAck /></Layout></ProtectedRoute>} />
            <Route path="/admin/norms" element={<ProtectedRoute role="admin"><Layout><AdminNorms /></Layout></ProtectedRoute>} />
            <Route path="/admin/dmr-report" element={<ProtectedRoute role="admin"><Layout><AdminDmrReport /></Layout></ProtectedRoute>} />
            <Route path="/admin/qq-report" element={<ProtectedRoute role="admin"><Layout><AdminQqReport /></Layout></ProtectedRoute>} />
            <Route path="/admin/procurement-report" element={<ProtectedRoute role="admin"><Layout><AdminProcurementReport /></Layout></ProtectedRoute>} />
            <Route path="/admin/bmc-dmr" element={<ProtectedRoute role="admin"><Layout><AdminBmcDmr /></Layout></ProtectedRoute>} />
            <Route path="/admin/super" element={<ProtectedRoute role="admin"><Layout><AdminSuper /></Layout></ProtectedRoute>} />
            <Route path="/admin/super/users" element={<ProtectedRoute role="admin"><Layout><AdminSuperLogins /></Layout></ProtectedRoute>} />
            <Route path="/admin/super/audit" element={<ProtectedRoute role="admin"><Layout><AdminSuperAudit /></Layout></ProtectedRoute>} />
            <Route path="/admin/bmc-utilisation" element={<ProtectedRoute role="admin"><Layout><AdminBmcUtilisation /></Layout></ProtectedRoute>} />
            <Route path="/admin/bmc-profit-loss" element={<ProtectedRoute role="admin"><Layout><AdminBmcProfitLoss /></Layout></ProtectedRoute>} />
            <Route path="/admin/bmc-receipts" element={<ProtectedRoute role="admin"><Layout><AdminBmcReceipts /></Layout></ProtectedRoute>} />
            <Route path="/admin/bmc-report" element={<Navigate to="/admin/bmc-detail" replace />} />
            <Route path="/admin/bmcs" element={<ProtectedRoute role="admin"><Layout><AdminBmcs /></Layout></ProtectedRoute>} />
            <Route path="/admin/teams" element={<ProtectedRoute role="admin"><Layout><AdminTeams /></Layout></ProtectedRoute>} />
            <Route path="/admin/users" element={<ProtectedRoute role="admin"><Layout><AdminUsers /></Layout></ProtectedRoute>} />
            <Route path="/admin/analytics" element={<ProtectedRoute role="admin"><Layout><AdminDashboard /></Layout></ProtectedRoute>} />
            <Route path="/admin/milk" element={<Navigate to="/admin/bmc-detail" replace />} />
            <Route path="/admin/settings" element={<ProtectedRoute role="admin"><Layout><AdminSettings /></Layout></ProtectedRoute>} />
            <Route path="/admin/gate" element={<ProtectedRoute role="admin"><Layout><GateOperations activeView="receipt" /></Layout></ProtectedRoute>} />
            <Route path="/admin/gate/gross-weight" element={<ProtectedRoute role="admin"><Layout><GateOperations activeView="gross" /></Layout></ProtectedRoute>} />
            <Route path="/admin/gate/tare-weight" element={<ProtectedRoute role="admin"><Layout><GateOperations activeView="tare" /></Layout></ProtectedRoute>} />
            <Route path="/admin/gate/tanker-out" element={<ProtectedRoute role="admin"><Layout><GateOperations activeView="exit" /></Layout></ProtectedRoute>} />
            <Route path="/admin/qc" element={<ProtectedRoute role="admin"><Layout><QCLab activeView="qc" /></Layout></ProtectedRoute>} />
            <Route path="/admin/qc/cip" element={<ProtectedRoute role="admin"><Layout><QCLab activeView="cip" /></Layout></ProtectedRoute>} />
            <Route path="/admin/qc/gate-pass" element={<ProtectedRoute role="admin"><Layout><QCLab activeView="gate-pass" /></Layout></ProtectedRoute>} />
            <Route path="/admin/unloading" element={<ProtectedRoute role="admin"><Layout><UnloadingBay /></Layout></ProtectedRoute>} />

            {/* BMC portal */}
            <Route path="/admin/milk-entry" element={<Navigate to="/admin/bmc-abstract" replace />} />
            <Route path="/bmc/milk-entry" element={<Navigate to="/bmc/dispatch" replace />} />
            <Route path="/bmc" element={<Navigate to="/bmc/dispatch" replace />} />
            <Route path="/bmc/analytics" element={<ProtectedRoute role="bmc"><Layout><BmcAnalytics /></Layout></ProtectedRoute>} />
            <Route path="/bmc/dispatch-analytics" element={<ProtectedRoute role="bmc"><Layout><UnitDashboard /></Layout></ProtectedRoute>} />
            <Route path="/bmc/dispatch" element={<ProtectedRoute role="bmc"><Layout><UnitRecords /></Layout></ProtectedRoute>} />
            <Route path="/bmc/records" element={<Navigate to="/bmc/dispatch" replace />} />
            <Route path="/bmc/tanker" element={<Navigate to="/bmc/dispatch" replace />} />

            {/* Plant Team Portals */}
            <Route path="/gate" element={<ProtectedRoute role={['gate', 'admin']}><Layout><GateOperations activeView="receipt" /></Layout></ProtectedRoute>} />
            <Route path="/gate/dispatch" element={<Navigate to="/gate" replace />} />
            <Route path="/gate/gross-weight" element={<ProtectedRoute role={['gate', 'admin']}><Layout><GateOperations activeView="gross" /></Layout></ProtectedRoute>} />
            <Route path="/gate/tare-weight" element={<ProtectedRoute role={['gate', 'admin']}><Layout><GateOperations activeView="tare" /></Layout></ProtectedRoute>} />
            <Route path="/gate/tanker-out" element={<ProtectedRoute role={['gate', 'admin']}><Layout><GateOperations activeView="exit" /></Layout></ProtectedRoute>} />
            <Route path="/gate/records" element={<ProtectedRoute role={['gate', 'admin']}><Layout><PlantRecords /></Layout></ProtectedRoute>} />
            <Route path="/qc" element={<ProtectedRoute role={['qc', 'admin']}><Layout><QCLab activeView="qc" /></Layout></ProtectedRoute>} />
            <Route path="/qc/cip" element={<ProtectedRoute role={['qc', 'admin']}><Layout><QCLab activeView="cip" /></Layout></ProtectedRoute>} />
            <Route path="/qc/gate-pass" element={<ProtectedRoute role={['qc', 'admin']}><Layout><QCLab activeView="gate-pass" /></Layout></ProtectedRoute>} />
            <Route path="/qc/records" element={<ProtectedRoute role={['qc', 'admin']}><Layout><PlantRecords /></Layout></ProtectedRoute>} />
            <Route path="/unloading" element={<ProtectedRoute role={['unloading', 'admin']}><Layout><UnloadingBay /></Layout></ProtectedRoute>} />
            <Route path="/unloading/records" element={<ProtectedRoute role={['unloading', 'admin']}><Layout><PlantRecords /></Layout></ProtectedRoute>} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
    </QueryClientProvider>
  );
}
