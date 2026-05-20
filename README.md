# json-to-ubl

Convert JSON invoice data to UBL Invoice 2.1 XML (EN 16931 / Factur-X compliant).

## Features

- CLI for file or stdin input
- Programmatic API for Node.js
- Optional offline country resolution

## Requirements

- Node.js >= 18

## Install

Local install in this repo:

```bash
npm install
```

Global install from the repo:

```bash
npm install -g .
```

## CLI usage

```bash
json-to-ubl invoice.json --seller seller.json --output invoice.xml
cat invoice.json | json-to-ubl --seller seller.json > invoice.xml
```

Options:

- --seller FILE       JSON file with seller/company data (required)
- --output FILE       Write XML here instead of stdout
- --offline           Skip restcountries.com API calls
- --days NUMBER       Default payment days when due_date is absent (default: 30)
- --currency CODE     ISO 4217 currency code (default: EUR)
- --help              Show help

## Programmatic usage

```javascript
import { jsonToUblXml } from 'json-to-ubl';

const xml = await jsonToUblXml(invoiceData, sellerData, {
  offline: false,
  defaultPaymentDays: 30,
  currency: 'EUR',
});
```

## Input JSON schema (informal)

All fields are optional unless stated. Dates must be in YYYY-MM-DD.

### Invoice JSON

Top-level fields:

- number: string (invoice number; default: INV-001)
- date: string (issue date)
- due_date: string (due date; defaults to date + `defaultPaymentDays`)
- notes: string (added as a note)
- vat_rate: number (default VAT rate for lines; default: 20)
- unit_code: string (default UOM for lines; default: C62)
- seller_vat: string (used if seller JSON omits VAT)
- seller_siren: string (used if seller JSON omits SIREN)

Client fields (either nested `client` or legacy flat `client_*`):

- client.name / client_displayname: string (buyer name)
- client.endpoint_id / client_endpoint_id / client.endpoint / client_endpoint: string
- client.vat / client_vat: string
- client.siren / client_siren: string
- client.address / client_address: string
- client.zipcode / client_zipcode: string
- client.city_name / client_city_name / client.city / client_city: string
- client.country_code / client_country: string or number (ISO2 or ccn3)
- client_id: string or number (fallback endpoint ID)

Lines array (`lines`):

- description: string
- quantity: number (default: 1)
- unit_price: number (default: 0)
- line_total_tax_exclusive: number (defaults to quantity * unit_price)
- line_total_vat: number (defaults to line_total_tax_exclusive * vat_rate / 100)
- vat_rate: number (default: vat_rate)
- unit_code: string (default: unit_code)

### Seller JSON

- name / displayname / formal_name: string (seller name)
- vat: string
- siren: string
- endpoint_id / endpointId: string
- address: string
- zipcode / postcode: string
- city_name / city: string
- email: string
- phone: string
- country / country_code: string or number (ISO2 or ccn3)

## Samples

- [samples/sample-invoice.json](samples/sample-invoice.json)
- [samples/sample-seller.json](samples/sample-seller.json)

## License

MIT. See [LICENSE](LICENSE).
