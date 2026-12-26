import { useParams } from 'react-router-dom';
import { ProductRegisterView } from '../../components/ProductRegisterView';
import { Page, PageHeader } from '../../components/PageLayout';

const TITLES: Record<string, string> = {
  curd: 'Curd Production and Sale', cup_curd: 'Cup Curd Production and Sale', curd_packing: 'Curd Packing Material',
  khoa: 'Khoa Production and Sale', khoa_packing: 'Khoa Packing Material', butter: 'Butter Production and Sale', butter_packing: 'Butter Packing Material',
};

/** One section of the products stock statement: the product register of that section's products. */
export default function ProductSection() {
  const { section = '' } = useParams();
  return (
    <Page>
      <PageHeader title={TITLES[section] ?? 'Products Stock Statement'} subtitle="Opening, receipts, disposals and closing for each day." />
      <ProductRegisterView key={section} section={section} />
    </Page>
  );
}
