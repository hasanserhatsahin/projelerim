/** Yeni kayıt ekranından, onu açan ekrana seçilen kaydı geri iletmek için basit bir kanal */
let lastCustomerId: number | null = null;
export const pickBus = {
  setCustomer(id: number) { lastCustomerId = id; },
  takeCustomer(): number | null { const id = lastCustomerId; lastCustomerId = null; return id; },
};
