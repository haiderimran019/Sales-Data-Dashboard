/** Choosing a model must not depend on the months it is later scored on. */
import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outfile = join(tmpdir(), `forecast-holdout-${process.pid}.mjs`);
await build({ entryPoints: [join(root, "src/lib/forecaster.ts")], outfile, bundle: true, format: "esm", platform: "node", logLevel: "silent" });
const { forecastSeries } = await import(pathToFileURL(outfile));
after(() => rmSync(outfile, { force: true }));

const [header, ...lines] = readFileSync(join(root, "../warehouse/results/monthly_sales.csv"), "utf8").trim().split("\n").map((line) => line.split(","));
const series = (column) => lines.map((cells) => ({ period: cells[0], value: Number(cells[header.indexOf(column)]) }));

for (const measure of ["sales", "profit"]) {
  test(`changing the holdout months does not change the ${measure} model that is chosen`, () => {
    const real = series(measure);
    assert.equal(real.length, 48);
    const { method, validation } = forecastSeries(real, measure);
    assert.equal(validation.holdoutRange.start, "2017-01");
    for (const factor of [-5, 0, 10]) {
      const changed = real.map((point) => (point.period >= "2017-01" ? { ...point, value: point.value * factor } : point));
      assert.equal(forecastSeries(changed, measure).method, method, `holdout times ${factor}`);
    }
  });
}
