import { round2 } from './format';

export interface LineInput {
  product_id: number | null;
  name: string;
  unit: string;
  qty: number;
  unit_price: number; // KDV hariç birim fiyat
  discount1: number; // %
  discount2: number; // % (1. iskontodan sonra kademeli)
  vat_rate: number; // %
}

export interface LineCalc extends LineInput {
  gross: number;
  discount_total: number; // satır iskontosu + dağıtılmış genel iskonto
  net: number;
  vat: number;
  total: number;
}

export interface DocCalc {
  lines: LineCalc[];
  gross_total: number;
  line_discount_total: number;
  general_discount_rate: number;
  general_discount_total: number;
  net_total: number;
  vat_total: number;
  grand_total: number;
  vat_breakdown: { rate: number; base: number; vat: number }[];
}

const clampPct = (p: number) => Math.min(100, Math.max(0, p || 0));

export function calcDocument(inputs: LineInput[], generalDiscountRate: number): DocCalc {
  const gdr = clampPct(generalDiscountRate);
  let gross_total = 0;
  let line_discount_total = 0;
  let general_discount_total = 0;
  let net_total = 0;
  let vat_total = 0;
  const vatMap = new Map<number, { base: number; vat: number }>();

  const lines: LineCalc[] = inputs.map((l) => {
    const gross = round2(l.qty * l.unit_price);
    const afterD1 = gross * (1 - clampPct(l.discount1) / 100);
    const afterD2 = afterD1 * (1 - clampPct(l.discount2) / 100);
    const lineNet = round2(afterD2);
    const lineDisc = round2(gross - lineNet);
    const genDisc = round2(lineNet * (gdr / 100));
    const net = round2(lineNet - genDisc);
    const vat = round2(net * (l.vat_rate / 100));
    const total = round2(net + vat);

    gross_total += gross;
    line_discount_total += lineDisc;
    general_discount_total += genDisc;
    net_total += net;
    vat_total += vat;
    const v = vatMap.get(l.vat_rate) ?? { base: 0, vat: 0 };
    v.base += net;
    v.vat += vat;
    vatMap.set(l.vat_rate, v);

    return { ...l, gross, discount_total: round2(lineDisc + genDisc), net, vat, total };
  });

  return {
    lines,
    gross_total: round2(gross_total),
    line_discount_total: round2(line_discount_total),
    general_discount_rate: gdr,
    general_discount_total: round2(general_discount_total),
    net_total: round2(net_total),
    vat_total: round2(vat_total),
    grand_total: round2(net_total + vat_total),
    vat_breakdown: [...vatMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([rate, v]) => ({ rate, base: round2(v.base), vat: round2(v.vat) })),
  };
}
