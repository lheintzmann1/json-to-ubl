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

## Samples

- [samples/sample-invoice.json](samples/sample-invoice.json)
- [samples/sample-seller.json](samples/sample-seller.json)

## License

MIT. See [LICENSE](LICENSE).
