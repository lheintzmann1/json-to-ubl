import { CountryResolver } from './country-resolver.js';

const CBC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';
const CAC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
const UBL = 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function escapeXml(value) {
  if (value === undefined || value === null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeDate(value, label) {
  if (value === undefined || value === null || value === '') return null;
  const str = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    throw new Error(`Invalid ${label} (expected YYYY-MM-DD): ${value}`);
  }
  const d = new Date(`${str}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid ${label}: ${value}`);
  }
  return str;
}

function toNumber(value, fallback, label) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`Invalid number for ${label}: ${value}`);
  return n;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

/** Format a number to 2 decimal places for currency amounts. */
function formatAmount(value) {
  if (!Number.isFinite(value)) throw new Error(`Invalid amount: ${value}`);
  return value.toFixed(2);
}

/** Format a VAT/tax percentage (integer if whole, decimal if fractional). */
function formatPercent(value) {
  if (!Number.isFinite(value)) throw new Error(`Invalid percent: ${value}`);
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** Add N days to a date string (YYYY-MM-DD). */
function addDays(dateStr, days) {
  const normalized = normalizeDate(dateStr, 'issue date');
  const d = new Date(`${normalized}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().split('T')[0];
}

// ─── Main converter ───────────────────────────────────────────────────────────

/**
 * Convert a JSON invoice object to a UBL Invoice 2.1 XML string (EN 16931 / Factur-X).
 *
 * @param {object}  invoiceData          The invoice payload (fields as returned by your API).
 * @param {object}  [sellerData={}]      Seller company data.
 * @param {object}  [options={}]
 * @param {CountryResolver} [options.resolver]          Custom CountryResolver instance.
 * @param {string}  [options.defaultCountry='FR']       ISO alpha-2 fallback country code.
 * @param {boolean} [options.offline=false]             Skip restcountries.com calls.
 * @param {number}  [options.defaultPaymentDays=30]     Days added to issue date to compute due date.
 * @param {string}  [options.currency='EUR']            Invoice currency code.
 * @param {Array<string>} [options.extraNotes=[]]       Additional <cbc:Note> lines to append.
 * @param {boolean} [options.includeFrenchLegalNotes=true] Include default French legal notes.
 * @param {string}  [options.sellerEndpointSchemeId='0225'] Scheme ID for seller endpoint.
 * @param {string}  [options.sellerPartyIdSchemeId='0225']  Scheme ID for seller party identification.
 * @param {string}  [options.sellerCompanyIdSchemeId='0002'] Scheme ID for seller company ID.
 * @param {string}  [options.buyerEndpointSchemeId='0225']  Scheme ID for buyer endpoint.
 * @param {string}  [options.buyerPartyIdSchemeId='0225']   Scheme ID for buyer party identification.
 * @param {string}  [options.buyerCompanyIdSchemeId='0002'] Scheme ID for buyer company ID.
 *
 * @returns {Promise<string>} UBL XML string
 */
export async function jsonToUblXml(invoiceData, sellerData = {}, options = {}) {
  const {
    resolver = new CountryResolver({ defaultCode: options.defaultCountry || 'FR', offline: options.offline }),
    defaultPaymentDays = 30,
    currency = 'EUR',
    extraNotes = [],
    includeFrenchLegalNotes = true,
    sellerEndpointSchemeId = '0225',
    sellerPartyIdSchemeId = '0225',
    sellerCompanyIdSchemeId = '0002',
    buyerEndpointSchemeId = '0225',
    buyerPartyIdSchemeId = '0225',
    buyerCompanyIdSchemeId = '0002',
  } = options;
  const normalizedCurrency = String(currency || '').toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalizedCurrency)) {
    throw new Error(`Invalid currency code: ${currency}`);
  }
  const extraNotesList = Array.isArray(extraNotes) ? extraNotes : [extraNotes];

  // ── Dates ────────────────────────────────────────────────────────────────
  const today = new Date().toISOString().split('T')[0];
  const issueDate = normalizeDate(invoiceData.date, 'issue date') || today;
  const dueDate = normalizeDate(invoiceData.due_date, 'due date') || addDays(issueDate, defaultPaymentDays);

  // ── Seller ───────────────────────────────────────────────────────────────
  const sellerCountryRaw = sellerData.country ?? sellerData.country_code ?? 'FR';
  const sellerCountry = escapeXml(await resolver.resolve(sellerCountryRaw));

  const sellerName = escapeXml(sellerData.name || sellerData.displayname || sellerData.formal_name || 'Seller');
  const sellerVat = escapeXml(sellerData.vat || invoiceData.seller_vat || '');
  const sellerSiren = escapeXml(sellerData.siren || invoiceData.seller_siren || '');
  const sellerEndpointId = escapeXml(sellerData.endpoint_id || sellerData.endpointId || sellerVat || sellerSiren || '');
  const sellerStreet = escapeXml(sellerData.address || '');
  const sellerPostal = escapeXml(sellerData.zipcode || sellerData.postcode || '');
  const sellerCity = escapeXml(sellerData.city_name || sellerData.city || '');
  const sellerEmail = escapeXml(sellerData.email || '');
  const sellerPhone = escapeXml(sellerData.phone || '');

  // ── Buyer ────────────────────────────────────────────────────────────────
  const buyerCountryRaw = invoiceData.client?.country_code
    ?? invoiceData.client_country
    ?? 'FR';
  const buyerCountry = escapeXml(await resolver.resolve(buyerCountryRaw));

  const buyerName = escapeXml(
    invoiceData.client?.name
    || invoiceData.client_displayname
    || 'Customer'
  );
  // Endpoint ID: preference order matches EN 16931 recommendations
  const buyerEndpointId = escapeXml(
    invoiceData.client?.endpoint_id
    || invoiceData.client_endpoint_id
    || invoiceData.client?.endpoint
    || invoiceData.client_endpoint
    || invoiceData.client?.vat
    || invoiceData.client_vat
    || invoiceData.client?.siren
    || invoiceData.client_siren
    || String(invoiceData.client_id || '')
    || ''
  );
  const buyerSiren = escapeXml(invoiceData.client?.siren || invoiceData.client_siren || '');
  const buyerVat = escapeXml(invoiceData.client?.vat || invoiceData.client_vat || '');
  const buyerStreet = escapeXml(invoiceData.client?.address || invoiceData.client_address || '');
  const buyerPostal = escapeXml(invoiceData.client?.zipcode || invoiceData.client_zipcode || '');
  const buyerCity = escapeXml(
    invoiceData.client?.city_name
    || invoiceData.client_city_name
    || invoiceData.client_city
    || ''
  );

  // ── Line items ────────────────────────────────────────────────────────────
  const lineItems = (invoiceData.lines || []).map((line, idx) => {
    const quantity = toNumber(line.quantity, 1, `line ${idx + 1} quantity`);
    const unitPrice = toNumber(line.unit_price, 0, `line ${idx + 1} unit_price`);
    const computedLineAmount = quantity * unitPrice;
    const lineAmount = toNumber(line.line_total_tax_exclusive, computedLineAmount, `line ${idx + 1} line_total_tax_exclusive`);
    const vatRate = toNumber(line.vat_rate, toNumber(invoiceData.vat_rate, 20, 'invoice vat_rate'), `line ${idx + 1} vat_rate`);
    const computedLineTax = lineAmount * vatRate / 100;
    const lineTax = toNumber(line.line_total_vat, computedLineTax, `line ${idx + 1} line_total_vat`);
    const unitCode = String(line.unit_code || line.unitCode || invoiceData.unit_code || 'C62');
    return {
      description: escapeXml(line.description || 'Item'),
      quantity: round2(quantity),
      unitPrice: round2(unitPrice),
      lineAmount: round2(lineAmount),
      vatRate,
      lineTax: round2(lineTax),
      unitCode: escapeXml(unitCode),
    };
  });

  // ── Tax summary ───────────────────────────────────────────────────────────
  const taxByRate = new Map();
  for (const line of lineItems) {
    const bucket = taxByRate.get(line.vatRate) ?? { taxable: 0, tax: 0 };
    bucket.taxable += line.lineAmount;
    bucket.tax += line.lineTax;
    taxByRate.set(line.vatRate, bucket);
  }

  const totalTaxExclusive = round2(lineItems.reduce((s, l) => s + l.lineAmount, 0));
  const totalVat = round2(Array.from(taxByRate.values()).reduce((s, b) => s + b.tax, 0));
  const totalTaxInclusive = round2(totalTaxExclusive + totalVat);

  // ── Notes ─────────────────────────────────────────────────────────────────
  const notes = [
    ...(invoiceData.notes ? [escapeXml(invoiceData.notes)] : []),
    ...(includeFrenchLegalNotes
      ? [
        '#PMT#L\u2019indemnit\u00e9 forfaitaire l\u00e9gale pour frais de recouvrement est de 40 \u20ac.',
        '#PMD#\u00c0 d\u00e9faut de r\u00e8glement \u00e0 la date d\u2019\u00e9ch\u00e9ance, une p\u00e9nalit\u00e9 de 10\u00a0% du net \u00e0 payer sera applicable imm\u00e9diatement.',
        '#AAB#Aucun escompte pour paiement anticip\u00e9.',
      ]
      : []),
    ...extraNotesList.map(escapeXml),
  ];

  // ── XML fragments ──────────────────────────────────────────────────────────
  const notesXml = notes.length
    ? notes.map((n) => `  <cbc:Note>${n}</cbc:Note>`).join('\n')
    : '';

  const sellerEndpointXml = sellerEndpointId
    ? `      <cbc:EndpointID schemeID="${sellerEndpointSchemeId}">${sellerEndpointId}</cbc:EndpointID>`
    : '';
  const sellerPartyIdXml = sellerSiren
    ? `      <cac:PartyIdentification>\n        <cbc:ID schemeID="${sellerPartyIdSchemeId}">${sellerSiren}</cbc:ID>\n      </cac:PartyIdentification>`
    : '';
  const sellerVatXml = sellerVat
    ? `      <cac:PartyTaxScheme>\n        <cbc:CompanyID>${sellerVat}</cbc:CompanyID>\n        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>\n      </cac:PartyTaxScheme>`
    : '';
  const sellerCompanyIdXml = sellerSiren
    ? `      <cac:PartyLegalEntity>\n        <cbc:RegistrationName>${sellerName}</cbc:RegistrationName>\n        <cbc:CompanyID schemeID="${sellerCompanyIdSchemeId}">${sellerSiren}</cbc:CompanyID>\n      </cac:PartyLegalEntity>`
    : `      <cac:PartyLegalEntity>\n        <cbc:RegistrationName>${sellerName}</cbc:RegistrationName>\n      </cac:PartyLegalEntity>`;
  const sellerContactXml = sellerPhone || sellerEmail
    ? `      <cac:Contact>\n        ${sellerPhone ? `<cbc:Telephone>${sellerPhone}</cbc:Telephone>` : ''}\n        ${sellerEmail ? `<cbc:ElectronicMail>${sellerEmail}</cbc:ElectronicMail>` : ''}\n      </cac:Contact>`
    : '';

  const buyerEndpointXml = buyerEndpointId
    ? `      <cbc:EndpointID schemeID="${buyerEndpointSchemeId}">${buyerEndpointId}</cbc:EndpointID>`
    : '';
  const buyerPartyIdXml = buyerSiren
    ? `      <cac:PartyIdentification>\n        <cbc:ID schemeID="${buyerPartyIdSchemeId}">${buyerSiren}</cbc:ID>\n      </cac:PartyIdentification>`
    : '';
  const buyerVatXml = buyerVat
    ? `      <cac:PartyTaxScheme>\n        <cbc:CompanyID>${buyerVat}</cbc:CompanyID>\n        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>\n      </cac:PartyTaxScheme>`
    : '';
  const buyerCompanyIdXml = buyerSiren
    ? `      <cac:PartyLegalEntity>\n        <cbc:RegistrationName>${buyerName}</cbc:RegistrationName>\n        <cbc:CompanyID schemeID="${buyerCompanyIdSchemeId}">${buyerSiren}</cbc:CompanyID>\n      </cac:PartyLegalEntity>`
    : `      <cac:PartyLegalEntity>\n        <cbc:RegistrationName>${buyerName}</cbc:RegistrationName>\n      </cac:PartyLegalEntity>`;

  const sellerStreetXml = sellerStreet ? `        <cbc:StreetName>${sellerStreet}</cbc:StreetName>` : '';
  const sellerPostalXml = sellerPostal ? `        <cbc:PostalZone>${sellerPostal}</cbc:PostalZone>` : '';
  const sellerCityXml = sellerCity ? `        <cbc:CityName>${sellerCity}</cbc:CityName>` : '';

  const buyerStreetXml = buyerStreet ? `        <cbc:StreetName>${buyerStreet}</cbc:StreetName>` : '';
  const buyerPostalXml = buyerPostal ? `        <cbc:PostalZone>${buyerPostal}</cbc:PostalZone>` : '';
  const buyerCityXml = buyerCity ? `        <cbc:CityName>${buyerCity}</cbc:CityName>` : '';

  const taxSubtotalsXml = Array.from(taxByRate.entries())
    .map(([rate, bucket]) => `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${normalizedCurrency}">${formatAmount(bucket.taxable)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${normalizedCurrency}">${formatAmount(bucket.tax)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>${formatPercent(rate)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`)
    .join('\n');

  const invoiceLinesXml = lineItems
    .map((line, i) => `  <cac:InvoiceLine>
    <cbc:ID>${i + 1}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="${line.unitCode}">${formatAmount(line.quantity)}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${normalizedCurrency}">${formatAmount(line.lineAmount)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${line.description}</cbc:Name>
      <cbc:Description>${line.description}</cbc:Description>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>${formatPercent(line.vatRate)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="${normalizedCurrency}">${formatAmount(line.unitPrice)}</cbc:PriceAmount>
      <cbc:BaseQuantity unitCode="${line.unitCode}">${formatAmount(line.quantity)}</cbc:BaseQuantity>
    </cac:Price>
  </cac:InvoiceLine>`)
    .join('\n');

  // ── Assemble XML ──────────────────────────────────────────────────────────
  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="${UBL}" xmlns:cac="${CAC}" xmlns:cbc="${CBC}">
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:CustomizationID>urn:cen.eu:en16931:2017</cbc:CustomizationID>
  <cbc:ProfileID>M1</cbc:ProfileID>
  <cbc:ID>${escapeXml(invoiceData.number || 'INV-001')}</cbc:ID>
  <cbc:IssueDate>${issueDate}</cbc:IssueDate>
  <cbc:DueDate>${dueDate}</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
${notesXml}
  <cbc:DocumentCurrencyCode>${normalizedCurrency}</cbc:DocumentCurrencyCode>

  <cac:AccountingSupplierParty>
    <cac:Party>
${sellerEndpointXml}
${sellerPartyIdXml}
      <cac:PartyName>
        <cbc:Name>${sellerName}</cbc:Name>
      </cac:PartyName>
      <cac:PostalAddress>
${sellerStreetXml}
${sellerPostalXml}
${sellerCityXml}
        <cac:Country>
          <cbc:IdentificationCode>${sellerCountry}</cbc:IdentificationCode>
        </cac:Country>
      </cac:PostalAddress>
${sellerVatXml}
${sellerCompanyIdXml}
${sellerContactXml}
    </cac:Party>
  </cac:AccountingSupplierParty>

  <cac:AccountingCustomerParty>
    <cac:Party>
${buyerEndpointXml}
${buyerPartyIdXml}
      <cac:PartyName>
        <cbc:Name>${buyerName}</cbc:Name>
      </cac:PartyName>
      <cac:PostalAddress>
${buyerStreetXml}
${buyerPostalXml}
${buyerCityXml}
        <cac:Country>
          <cbc:IdentificationCode>${buyerCountry}</cbc:IdentificationCode>
        </cac:Country>
      </cac:PostalAddress>
${buyerVatXml}
${buyerCompanyIdXml}
    </cac:Party>
  </cac:AccountingCustomerParty>

  <cac:Delivery>
    <cbc:ActualDeliveryDate>${issueDate}</cbc:ActualDeliveryDate>
    <cac:DeliveryLocation>
      <cac:Address>
        <cac:Country>
          <cbc:IdentificationCode>${buyerCountry}</cbc:IdentificationCode>
        </cac:Country>
      </cac:Address>
    </cac:DeliveryLocation>
  </cac:Delivery>

  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${normalizedCurrency}">${formatAmount(totalVat)}</cbc:TaxAmount>
${taxSubtotalsXml}
  </cac:TaxTotal>

  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${normalizedCurrency}">${formatAmount(totalTaxExclusive)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${normalizedCurrency}">${formatAmount(totalTaxExclusive)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${normalizedCurrency}">${formatAmount(totalTaxInclusive)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${normalizedCurrency}">${formatAmount(totalTaxInclusive)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>

${invoiceLinesXml}
</Invoice>`;
}
