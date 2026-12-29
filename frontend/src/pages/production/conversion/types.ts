export type JobKind = 'sent' | 'received' | 'used' | 'made' | 'returned' | 'accepted';
export interface JobLine { id: number; kind: JobKind; entry_date: string; product_name: string; unit: string; qty: number; fat_pct: number; snf_pct: number; remarks: string; cancelled: boolean; mine: boolean }
export interface Balance { sent: number; received: number; used: number; made: number; returned: number; accepted: number; material_left: number; made_left: number; on_the_way: number; back_on_the_way: number }
export interface Job { id: number | null; key: string; status: string; owner_name: string; converter_name: string; material: string; unit: string; make_product: string; remarks: string; role: 'owner' | 'converter'; converter_in_app: boolean; can: JobKind[]; lines: JobLine[]; balance: Balance }
export interface Product { id: number; name: string; unit: string; code: string }
export interface Options { units: Array<{ id: number; name: string }>; bmcs: string[]; products: Product[] }

export const KIND_LABEL: Record<JobKind, string> = { sent: 'Material sent', received: 'Material received', used: 'Material used', made: 'Product made', returned: 'Product sent back', accepted: 'Product received back' };
export const unitName = (u: string) => (u.toLowerCase() === 'l' ? 'Lit' : u.toLowerCase() === 'nos' ? 'Nos' : 'KG');
export const byName = (products: Product[], name: string) => String(products.find((p) => p.name.toLowerCase() === name.toLowerCase())?.id ?? '');
