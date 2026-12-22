export type PayMethod = 'NAKIT' | 'KREDI_KARTI' | 'HAVALE' | 'CEK' | 'SENET';
export const PAY_METHODS: { key: PayMethod; label: string }[] = [
  { key: 'NAKIT', label: 'Nakit' },
  { key: 'KREDI_KARTI', label: 'Kredi Kartı' },
  { key: 'HAVALE', label: 'Havale/EFT' },
  { key: 'CEK', label: 'Çek' },
  { key: 'SENET', label: 'Senet' },
];
export const payLabel = (m: string) => PAY_METHODS.find((p) => p.key === m)?.label ?? m;
