/**
 * The dashboard must show the same months to every reader. These tests run the shipped code in a time
 * zone behind UTC and one ahead of it, because date bugs of this kind only show up in one of the two.
 */
import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const lib = resolve(dirname(fileURLToPath(import.meta.url)), "..", "src", "lib");
const outfile = join(tmpdir(), `dashboard-lib-${process.pid}.mjs`);
await build({
  stdin: {
    contents: 'export * from "./analytics.ts"; export { dateLabel } from "./utils.ts"; export { dateValue } from "./universalParser.ts";',
    resolveDir: lib,
  },
  outfile, bundle: true, format: "esm", platform: "node", logLevel: "silent",
});
const { dateLabel, dateValue, monthly, orderFrequency } = await import(pathToFileURL(outfile));
after(() => rmSync(outfile, { force: true }));

const line = (orderId, customerId = "C1") => ({ orderId, customerId, customerName: "Ann Lee", orderDate: new Date(Date.UTC(2017, 4, 1)), sales: 10, profit: 1 });

for (const zone of ["America/Los_Angeles", "Asia/Karachi"]) {
  test(`an order on the 1st stays in its own month in ${zone}`, () => {
    process.env.TZ = zone;
    assert.equal(monthly([line("O1")])[0].key, "2017-05");
    assert.equal(dateLabel(line("O1").orderDate), "May 1, 2017");
    for (const text of ["2017-05-01", "2017/5/1", "5/1/2017", "1 May 2017"]) {
      assert.equal(dateValue(text).toISOString().slice(0, 10), "2017-05-01", text);
    }
  });
}

test("order frequency counts orders, not the lines on them", () => {
  const counted = (rows) => Object.fromEntries(orderFrequency(rows).map((b) => [b.label, b.count]));
  assert.equal(counted([line("O1"), line("O1"), line("O1")])["1 order"], 1);
  assert.equal(counted([line("O1"), line("O2"), line("O3", "C2")])["2–3 orders"], 1);
});
