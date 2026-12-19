import assert from 'node:assert/strict';
import test from 'node:test';
import { assessStudyTelemetry, publicStudyOverview } from './publicDatasets.ts';

const normal = {
  productType: 'M' as const, airTemperatureK: 298, processTemperatureK: 309,
  rotationalSpeedRpm: 1500, torqueNm: 40, toolWearMin: 40,
};

test('estudo público: ferramenta desgastada tem risco maior que operação normal', () => {
  const worn = assessStudyTelemetry({ ...normal, toolWearMin: 230, torqueNm: 45 });
  const ok = assessStudyTelemetry(normal);
  assert.ok(worn.score > ok.score);
  assert.equal(worn.likelyModes[0].mode, 'TWF');
  assert.match(worn.intervalSuggestion, /Encurtar/);
  assert.match(worn.disclaimer, /Não é previsão garantida/);
});

test('estudo público: pouca dissipação de calor aponta HDF', () => {
  const hot = assessStudyTelemetry({
    ...normal, airTemperatureK: 302, processTemperatureK: 309, rotationalSpeedRpm: 1200,
  });
  assert.ok(hot.factors.some((f) => f.includes('dissipação')));
  assert.equal(hot.likelyModes[0].mode, 'HDF');
});

test('visão de estudo é rotulada, traz métricas, fontes e limites', () => {
  const overview = publicStudyOverview();
  assert.match(overview.label, /não é dado de cliente/);
  assert.equal(overview.metrics.records, 10000);
  assert.ok(overview.metrics.test.auc > 0.7);
  assert.ok(overview.sources.some((s) => s.name.includes('AI4I') && s.license === 'CC BY 4.0'));
  assert.ok(overview.sources.some((s) => s.name.includes('Microsoft') && s.use.includes('NÃO incorporado')));
  assert.ok(overview.examples.length >= 3);
  assert.ok(overview.limits.length >= 3);
});
