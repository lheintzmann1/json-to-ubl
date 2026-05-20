#!/usr/bin/env node
/**
 * json-to-ubl CLI
 *
 * Usage:
 *   json-to-ubl invoice.json --seller seller.json [--output invoice.xml]
 *   cat invoice.json | json-to-ubl --seller seller.json
 *
 * Options:
 *   --seller  <file>     JSON file containing seller data  (required)
 *   --output  <file>     Write XML to this file instead of stdout
 *   --offline            Skip restcountries.com (use seed map only)
 *   --days    <number>   Default payment days if due_date is absent (default: 30)
 *   --currency <code>    Currency code (default: EUR)
 *   --help               Show this help message
 */

import { readFile, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { existsSync } from 'node:fs';
import { jsonToUblXml } from '../src/index.js';

// ── Parse CLI args ────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const opts = {};
const positional = [];

for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--help' || arg === '-h') {
    printHelp();
    process.exit(0);
  } else if (arg === '--offline') {
    opts.offline = true;
  } else if (arg.startsWith('--')) {
    const key = arg.slice(2);
    opts[key] = args[++i];
  } else {
    positional.push(arg);
  }
}

if (!opts.seller) {
  die('Error: --seller <file> is required.\nRun with --help for usage.');
}

// ── Load input ────────────────────────────────────────────────────────────────
async function readInvoice() {
  const inputFile = positional[0];
  if (inputFile) {
    if (!existsSync(inputFile)) die(`Error: invoice file not found: ${inputFile}`);
    return readFile(inputFile, 'utf8');
  }
  // Read from stdin
  if (process.stdin.isTTY) {
    die('Error: no invoice file given and stdin is a terminal.\nRun with --help for usage.');
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => chunks.push(chunk));
    process.stdin.on('end', () => resolve(chunks.join('')));
    process.stdin.on('error', reject);
  });
}

function die(msg) {
  process.stderr.write(msg + '\n');
  process.exit(1);
}

function printHelp() {
  process.stdout.write(`
json-to-ubl  –  Convert JSON invoice data to UBL Invoice 2.1 XML (EN 16931)

Usage:
  json-to-ubl [invoice.json] --seller seller.json [options]
  cat invoice.json | json-to-ubl --seller seller.json [options]

Options:
  --seller  <file>     JSON file with seller/company data          (required)
  --output  <file>     Write XML here instead of stdout
  --offline            Skip restcountries.com API calls
  --days    <number>   Default payment days when due_date is absent (default: 30)
  --currency <code>    ISO 4217 currency code                      (default: EUR)
  --help               Show this help

Examples:
  json-to-ubl invoice.json --seller my-company.json --output invoice.xml
  json-to-ubl invoice.json --seller my-company.json --offline
  cat invoice.json | json-to-ubl --seller my-company.json > invoice.xml
`.trimStart());
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function main() {
  let invoiceJson, sellerJson;

  try {
    invoiceJson = await readInvoice();
  } catch (err) {
    die(`Error reading invoice: ${err.message}`);
  }

  try {
    sellerJson = await readFile(opts.seller, 'utf8');
  } catch (err) {
    die(`Error reading seller file "${opts.seller}": ${err.message}`);
  }

  let invoiceData, sellerData;
  try {
    invoiceData = JSON.parse(invoiceJson);
  } catch (err) {
    die(`Error parsing invoice JSON: ${err.message}`);
  }
  try {
    sellerData = JSON.parse(sellerJson);
  } catch (err) {
    die(`Error parsing seller JSON: ${err.message}`);
  }

  let xml;
  try {
    xml = await jsonToUblXml(invoiceData, sellerData, {
      offline: opts.offline ?? false,
      defaultPaymentDays: opts.days ? Number(opts.days) : 30,
      currency: opts.currency || 'EUR',
    });
  } catch (err) {
    die(`Conversion error: ${err.message}`);
  }

  if (opts.output) {
    await writeFile(opts.output, xml, 'utf8');
    process.stderr.write(`Written to ${opts.output}\n`);
  } else {
    process.stdout.write(xml + '\n');
  }
}

main().catch((err) => die(`Unexpected error: ${err.message}`));
