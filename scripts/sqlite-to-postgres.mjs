#!/usr/bin/env node
// One-off copy of the old SQLite database into Postgres (the move off
// SQLite + Litestream). Safe to re-run: rows that already exist are skipped.
//
//   SQLITE_PATH=./dev.sqlite DATABASE_URL=postgresql://… node scripts/sqlite-to-postgres.mjs
//
// Needs Node >= 22.5 (node:sqlite) and a Postgres that already has the schema
// (`npx prisma migrate deploy`). Run it from a workstation against a copy of
// /data/dev.sqlite; the production image does not need to change for it.

import { DatabaseSync } from "node:sqlite";
import { Prisma, PrismaClient } from "@prisma/client";

// Parents before children (foreign keys).
const MODELS_IN_ORDER = [
  "Session",
  "Widget",
  "WidgetProduct",
  "ChildProduct",
  "WidgetChildProduct",
  "VariantDetails",
  "InventoryLevel",
  "MarketPrice",
  "ShopOrderMetric",
  "ShopOrderLineItem",
  "WidgetClickEvent",
  "MarketWarehouse",
];

const BATCH_SIZE = 500;

const sqlitePath = process.env.SQLITE_PATH;
if (!sqlitePath) {
  console.error("SQLITE_PATH is required");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

// Prisma's SQLite connector stores DateTime as epoch milliseconds, or as
// text when the row was written by SQL (CURRENT_TIMESTAMP is UTC).
function toDate(value) {
  if (typeof value === "number" || typeof value === "bigint") {
    return new Date(Number(value));
  }
  const text = String(value);
  if (/^\d+$/.test(text)) return new Date(Number(text));
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(text);
  return new Date(hasZone ? text : `${text.replace(" ", "T")}Z`);
}

function convert(field, value) {
  if (value === null || value === undefined) {
    // Prisma needs an explicit marker to write SQL NULL into a Json column.
    return field.type === "Json" ? Prisma.DbNull : null;
  }
  switch (field.type) {
    case "Boolean":
      return value === 1 || value === 1n || value === true || value === "true";
    case "DateTime":
      return toDate(value);
    case "BigInt":
      return BigInt(value);
    case "Int":
      return Number(value);
    case "Json":
      return typeof value === "string" ? JSON.parse(value) : value;
    default:
      return value;
  }
}

function tableExists(sqlite, name) {
  const row = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(name);
  return Boolean(row);
}

const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
const prisma = new PrismaClient();
const models = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [model.name, model]),
);

let failed = false;
try {
  for (const name of MODELS_IN_ORDER) {
    const model = models.get(name);
    if (!model) throw new Error(`Model ${name} is not in the Prisma schema`);
    if (!tableExists(sqlite, name)) {
      console.log(`${name}: no such table in SQLite, skipped`);
      continue;
    }

    const scalarFields = model.fields.filter((field) => field.kind === "scalar");
    const statement = sqlite.prepare(`SELECT * FROM "${name}"`);
    // Session.userId can exceed 2^53.
    statement.setReadBigInts(true);
    const rows = statement.all();

    const data = rows.map((row) => {
      const record = {};
      for (const field of scalarFields) {
        if (!(field.name in row)) continue; // column added after this copy
        record[field.name] = convert(field, row[field.name]);
      }
      return record;
    });

    const delegate = prisma[name.charAt(0).toLowerCase() + name.slice(1)];
    let inserted = 0;
    for (let start = 0; start < data.length; start += BATCH_SIZE) {
      const result = await delegate.createMany({
        data: data.slice(start, start + BATCH_SIZE),
        skipDuplicates: true,
      });
      inserted += result.count;
    }

    const total = await delegate.count();
    console.log(
      `${name}: ${rows.length} in SQLite, ${inserted} inserted, ${total} now in Postgres`,
    );
    if (total < rows.length) {
      failed = true;
      console.error(`${name}: Postgres has fewer rows than SQLite`);
    }
  }
} finally {
  await prisma.$disconnect();
  sqlite.close();
}

if (failed) process.exit(1);
console.log("Done.");
