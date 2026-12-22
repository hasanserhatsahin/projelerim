/**
 * e-Fatura / e-Arşiv katmanı.
 *
 * GİB'e doğrudan gönderim yapılamaz; gönderim bir özel entegratör (ör. Uyumsoft, Sovos/Foriba,
 * Logo, İzibiz, QNB eFinans, Mysoft...) üzerinden yapılır. Her entegratörün kendi API'si vardır.
 *
 * Bu modül:
 *  1) Faturayı UBL-TR 1.2 (UBL 2.1) XML'ine çevirir,
 *  2) Seçilen "sağlayıcı"ya (provider) gönderir:
 *     - mock: Test modu. Gerçek gönderim yapmaz, ETTN üretip GÖNDERİLDİ işaretler.
 *     - http: XML'i JSON içinde kendi ara katman (middleware) sunucunuza POST eder; o sunucu
 *             entegratörünüzün API'sini çağırır. (Sözleşme README'de.)
 * Yeni bir entegratör için EInvoiceProvider arayüzünü uygulamanız yeterlidir.
 */
import type { DocumentFull } from './repo';
import { getSettings } from './repo';
import { CompanyInfo } from './zpl';

export interface SendResult { ok: boolean; uuid: string | null; message: string; documentNo?: string | null }
export interface EInvoiceProvider {
  name: string;
  send(full: DocumentFull, xml: string, uuid: string, settings: Record<string, string>): Promise<SendResult>;
}

export function uuidv4(): string {
  const bytes = new Uint8Array(16);
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`.toUpperCase();
}

const x = (s: string | number | null | undefined) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const amt = (n: number) => n.toFixed(2);

const UNIT_CODES: Record<string, string> = {
  ADET: 'C62', AD: 'C62', KG: 'KGM', GR: 'GRM', LT: 'LTR', LITRE: 'LTR', MT: 'MTR', METRE: 'MTR', M2: 'MTK',
  M3: 'MTQ', KOLI: 'CS', 'KOLİ': 'CS', PAKET: 'PA', KUTU: 'BX', TON: 'TNE', DUZINE: 'DZN', SET: 'SET', CIFT: 'PR',
};
export const unitCode = (u: string) => UNIT_CODES[u.toUpperCase().replace(/\s/g, '')] ?? 'C62';

function party(p: { name: string; taxNo: string; taxOffice: string; address: string; district: string; city: string; phone: string; email: string }) {
  const isPerson = p.taxNo.length === 11;
  const [first, ...rest] = p.name.trim().split(/\s+/);
  return `<cac:Party>
      <cac:PartyIdentification><cbc:ID schemeID="${isPerson ? 'TCKN' : 'VKN'}">${x(p.taxNo)}</cbc:ID></cac:PartyIdentification>
      ${isPerson ? '' : `<cac:PartyName><cbc:Name>${x(p.name)}</cbc:Name></cac:PartyName>`}
      <cac:PostalAddress>
        <cbc:StreetName>${x(p.address)}</cbc:StreetName>
        <cbc:CitySubdivisionName>${x(p.district || p.city)}</cbc:CitySubdivisionName>
        <cbc:CityName>${x(p.city)}</cbc:CityName>
        <cac:Country><cbc:Name>Türkiye</cbc:Name></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme><cac:TaxScheme><cbc:Name>${x(p.taxOffice)}</cbc:Name></cac:TaxScheme></cac:PartyTaxScheme>
      <cac:Contact><cbc:Telephone>${x(p.phone)}</cbc:Telephone><cbc:ElectronicMail>${x(p.email)}</cbc:ElectronicMail></cac:Contact>
      ${isPerson ? `<cac:Person><cbc:FirstName>${x(first)}</cbc:FirstName><cbc:FamilyName>${x(rest.join(' ') || first)}</cbc:FamilyName></cac:Person>` : ''}
    </cac:Party>`;
}

/** e-Arşiv gönderim şekli: müşterinin e-postası varsa ELEKTRONIK, yoksa (yazıcıdan verilen) KAGIT */
export function earsivSendType(full: DocumentFull): 'ELEKTRONIK' | 'KAGIT' {
  return full.customer.email && /\S+@\S+\.\S+/.test(full.customer.email) ? 'ELEKTRONIK' : 'KAGIT';
}

export function buildUblXml(full: DocumentFull, company: CompanyInfo, uuid: string): string {
  const { doc, lines, customer, calc } = full;
  const profile = doc.einvoice_profile ?? (customer.is_einvoice_user ? 'TICARIFATURA' : 'EARSIVFATURA');
  const date = doc.date.slice(0, 10);
  const time = (doc.date.slice(11, 19) || '00:00:00').padEnd(8, ':00');
  // İskontolar satır düzeyinde (InvoiceLine/AllowanceCharge) verilir; satır tutarları iskonto sonrasıdır.
  // Belge düzeyi AllowanceTotalAmount bilgi amaçlıdır (GİB görüntüleyicide “Toplam İskonto”).
  const totalDiscount = calc.line_discount_total + calc.general_discount_total;
  const tc = 'currencyID="TRY"';

  const taxSubtotals = calc.vat_breakdown.map((v) => `
    <cac:TaxSubtotal>
      <cbc:TaxableAmount ${tc}>${amt(v.base)}</cbc:TaxableAmount>
      <cbc:TaxAmount ${tc}>${amt(v.vat)}</cbc:TaxAmount>
      <cbc:Percent>${v.rate}</cbc:Percent>
      <cac:TaxCategory>${v.rate === 0 ? '<cbc:TaxExemptionReasonCode>351</cbc:TaxExemptionReasonCode><cbc:TaxExemptionReason>KDV - Diğerleri</cbc:TaxExemptionReason>' : ''}<cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>`).join('');

  const invLines = calc.lines.map((l, i) => {
    const pct = l.gross > 0 ? l.discount_total / l.gross : 0;
    return `
  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="${unitCode(l.unit)}">${l.qty}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount ${tc}>${amt(l.net)}</cbc:LineExtensionAmount>
    ${l.discount_total > 0 ? `<cac:AllowanceCharge>
      <cbc:ChargeIndicator>false</cbc:ChargeIndicator>
      <cbc:MultiplierFactorNumeric>${pct.toFixed(4)}</cbc:MultiplierFactorNumeric>
      <cbc:Amount ${tc}>${amt(l.discount_total)}</cbc:Amount>
      <cbc:BaseAmount ${tc}>${amt(l.gross)}</cbc:BaseAmount>
    </cac:AllowanceCharge>` : ''}
    <cac:TaxTotal>
      <cbc:TaxAmount ${tc}>${amt(l.vat)}</cbc:TaxAmount>
      <cac:TaxSubtotal>
        <cbc:TaxableAmount ${tc}>${amt(l.net)}</cbc:TaxableAmount>
        <cbc:TaxAmount ${tc}>${amt(l.vat)}</cbc:TaxAmount>
        <cbc:Percent>${l.vat_rate}</cbc:Percent>
        <cac:TaxCategory>${l.vat_rate === 0 ? '<cbc:TaxExemptionReasonCode>351</cbc:TaxExemptionReasonCode><cbc:TaxExemptionReason>KDV - Diğerleri</cbc:TaxExemptionReason>' : ''}<cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
      </cac:TaxSubtotal>
    </cac:TaxTotal>
    <cac:Item><cbc:Name>${x(l.name)}</cbc:Name>${lines[i]?.product_id ? `<cac:SellersItemIdentification><cbc:ID>${lines[i].product_id}</cbc:ID></cac:SellersItemIdentification>` : ''}</cac:Item>
    <cac:Price><cbc:PriceAmount ${tc}>${l.unit_price.toFixed(4)}</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
  xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2">
  <ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>TR1.2</cbc:CustomizationID>
  <cbc:ProfileID>${profile}</cbc:ProfileID>
  <cbc:ID>${x(doc.doc_no)}</cbc:ID>
  <cbc:CopyIndicator>false</cbc:CopyIndicator>
  <cbc:UUID>${uuid}</cbc:UUID>
  <cbc:IssueDate>${date}</cbc:IssueDate>
  <cbc:IssueTime>${time}</cbc:IssueTime>
  <cbc:InvoiceTypeCode>SATIS</cbc:InvoiceTypeCode>
  ${doc.note ? `<cbc:Note>${x(doc.note)}</cbc:Note>` : ''}
  <cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode>
  <cbc:LineCountNumeric>${lines.length}</cbc:LineCountNumeric>${profile === 'EARSIVFATURA' ? `
  <cac:AdditionalDocumentReference>
    <cbc:ID>${uuid}</cbc:ID>
    <cbc:IssueDate>${date}</cbc:IssueDate>
    <cbc:DocumentTypeCode>GONDERIM_SEKLI</cbc:DocumentTypeCode>
    <cbc:DocumentType>${earsivSendType(full)}</cbc:DocumentType>
  </cac:AdditionalDocumentReference>` : ''}
  <cac:AccountingSupplierParty>
    ${party({ name: company.company_name, taxNo: company.company_tax_no, taxOffice: company.company_tax_office, address: company.company_address, district: '', city: company.company_city, phone: company.company_phone, email: company.company_email })}
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    ${party({ name: customer.name, taxNo: customer.tax_no ?? '', taxOffice: customer.tax_office ?? '', address: customer.address ?? '', district: customer.district ?? '', city: customer.city ?? '', phone: customer.phone ?? '', email: customer.email ?? '' })}
  </cac:AccountingCustomerParty>
  <cac:TaxTotal>
    <cbc:TaxAmount ${tc}>${amt(calc.vat_total)}</cbc:TaxAmount>${taxSubtotals}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount ${tc}>${amt(calc.net_total)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount ${tc}>${amt(calc.net_total)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount ${tc}>${amt(calc.grand_total)}</cbc:TaxInclusiveAmount>
    <cbc:AllowanceTotalAmount ${tc}>${amt(totalDiscount)}</cbc:AllowanceTotalAmount>
    <cbc:PayableAmount ${tc}>${amt(calc.grand_total)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>${invLines}
</Invoice>`;
}

// ---- Base64 (UTF-8) ----
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function utf8Base64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    out += i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=';
    out += i + 2 < bytes.length ? B64[n & 63] : '=';
  }
  return out;
}

// ---- Sağlayıcılar ----
const mockProvider: EInvoiceProvider = {
  name: 'Test Modu',
  async send(_full, _xml, uuid) {
    await new Promise((r) => setTimeout(r, 600));
    return { ok: true, uuid, message: 'TEST MODU: GİB\'e gönderilmedi.' };
  },
};

const httpProvider: EInvoiceProvider = {
  name: 'Entegratör (HTTP ara katman)',
  async send(full, xml, uuid, s) {
    if (!s.einvoice_endpoint) return { ok: false, uuid: null, message: 'Ayarlarda entegratör adresi (endpoint) boş.' };
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (s.einvoice_token) headers.Authorization = `Bearer ${s.einvoice_token}`;
    else if (s.einvoice_username) headers.Authorization = `Basic ${utf8Base64(`${s.einvoice_username}:${s.einvoice_password}`)}`;
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 30000);
    try {
      const res = await fetch(s.einvoice_endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          uuid,
          documentNo: full.doc.doc_no,
          profile: full.doc.einvoice_profile,
          receiverTaxNo: full.customer.tax_no,
          receiverAlias: full.customer.einvoice_alias,
          receiverEmail: full.customer.email,
          earsivSendType: full.doc.einvoice_profile === 'EARSIVFATURA' ? earsivSendType(full) : null,
          total: full.calc.grand_total,
          xmlBase64: utf8Base64(xml),
        }),
      });
      const text = await res.text();
      let body: { success?: boolean; uuid?: string; message?: string; documentNo?: string } = {};
      try { body = JSON.parse(text); } catch { body = { message: text.slice(0, 300) }; }
      if (!res.ok || body.success === false) {
        return { ok: false, uuid: null, message: body.message || `HTTP ${res.status}` };
      }
      return { ok: true, uuid: body.uuid || uuid, message: body.message || 'Gönderildi', documentNo: body.documentNo || null };
    } catch (e) {
      return { ok: false, uuid: null, message: (e as Error).name === 'AbortError' ? 'Zaman aşımı' : (e as Error).message };
    } finally {
      clearTimeout(t);
    }
  },
};

export const PROVIDERS: Record<string, EInvoiceProvider> = { mock: mockProvider, http: httpProvider };

export async function validateForEInvoice(full: DocumentFull): Promise<string[]> {
  const s = await getSettings();
  const errs: string[] = [];
  if (!/^\d{10}$|^\d{11}$/.test(s.company_tax_no)) errs.push('Firma VKN/TCKN (Ayarlar) 10 veya 11 haneli olmalı.');
  if (!s.company_tax_office) errs.push('Firma vergi dairesi (Ayarlar) boş.');
  if (!full.customer.tax_no || !/^\d{10}$|^\d{11}$/.test(full.customer.tax_no)) errs.push('Müşteri VKN/TCKN 10 veya 11 haneli olmalı (nihai tüketici için 11111111111).');
  if (!full.customer.address || !full.customer.city) errs.push('Müşteri adres ve il bilgisi zorunlu.');
  if (full.customer.is_einvoice_user && !full.customer.tax_office) errs.push('e-Fatura mükellefi müşterinin vergi dairesi boş.');
  return errs;
}

/**
 * ÖNEMLİ: full.doc.einvoice_uuid gönderimden ÖNCE veritabanına yazılmış olmalı.
 * Böylece zaman aşımı sonrası tekrar gönderimde aynı ETTN kullanılır ve entegratör
 * mükerrer faturayı reddeder (aynı fatura GİB'e iki kez gitmez).
 */
export async function sendInvoice(full: DocumentFull): Promise<SendResult & { xml: string }> {
  const s = await getSettings();
  const provider = PROVIDERS[s.einvoice_provider] ?? mockProvider;
  const uuid = full.doc.einvoice_uuid;
  if (!uuid) throw new Error('ETTN gönderimden önce kaydedilmeli.');
  const xml = buildUblXml(full, s as unknown as CompanyInfo, uuid);
  const r = await provider.send(full, xml, uuid, s);
  return { ...r, xml };
}
