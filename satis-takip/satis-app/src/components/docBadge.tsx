import { Badge } from './ui';
import type { DocumentRow } from '../lib/repo';

export function docBadge(d: DocumentRow) {
  if (d.status === 'CANCELLED') return <Badge text="İptal" tone="red" />;
  if (d.type === 'RETURN') return <Badge text="İade" tone="green" />;
  if (d.type === 'ORDER') return <Badge text={d.status === 'INVOICED' ? 'Sipariş · Faturalandı' : 'Sipariş · Açık'} tone={d.status === 'INVOICED' ? 'green' : 'amber'} />;
  const prof = d.einvoice_profile === 'EARSIVFATURA' ? 'e-Arşiv' : 'e-Fatura';
  if (d.einvoice_status === 'SENT') return <Badge text={`${prof} · Gönderildi`} tone="green" />;
  if (d.einvoice_status === 'ERROR') return <Badge text={`${prof} · Hata`} tone="red" />;
  return <Badge text={`${prof} · Gönderilmedi`} tone="blue" />;
}
