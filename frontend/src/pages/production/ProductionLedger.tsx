import { ProductRegisterView } from '../../components/ProductRegisterView';
import { Page, PageHeader } from '../../components/PageLayout';

/** One ledger for every product: opening, receipts, disposals, gain / loss and closing, with entries typed here. */
export default function ProductionLedger() {
  return (
    <Page>
      <PageHeader title="Product Ledgers" subtitle="Choose a product to see its opening, receipts, disposals, gain / loss and closing for each day. New products are added on the Products page." />
      <ProductRegisterView entry />
    </Page>
  );
}
