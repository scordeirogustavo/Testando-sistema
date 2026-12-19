/**
 * Importa bases públicas permitidas, adapta ao formato de estudo do Disponzo,
 * treina/mede o modelo de risco e gera:
 *  - backend/publicDatasetModel.ts (coeficientes, métricas, exemplos)
 *  - data/public-datasets/study-sample.json (amostra adaptada)
 *
 * Licenças conferidas na fonte oficial antes do uso (ver
 * data/public-datasets/README.md). Microsoft Azure Predictive Maintenance NÃO
 * é baixado/incorporado (sem licença comercial/redistribuição clara). NASA
 * C-MAPSS é tentado na fonte oficial; se indisponível ou sem termos claros de
 * redistribuição, nenhum dado bruto dele é versionado.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const AI4I_URL = 'https://archive.ics.uci.edu/static/public/601/ai4i+2020+predictive+maintenance+dataset.zip';
const MAINTIE_URL = 'https://raw.githubusercontent.com/nlp-tlp/maintie/main/data/gold_release.json';
const MAINTNORM_URL = 'https://raw.githubusercontent.com/nlp-tlp/maintnorm/main/data/combined/train.norm';
const NASA_URL = 'https://phm-datasets.s3.amazonaws.com/NASA/6.+Turbofan+Engine+Degradation+Simulation+Data+Set.zip';

interface Row {
  type: 'L' | 'M' | 'H';
  air: number; proc: number; rpm: number; torque: number; wear: number;
  failure: number; modes: string[];
}

function features(r: Row): number[] {
  return [r.air, r.proc, r.proc - r.air, r.rpm, r.torque, r.wear,
    (r.rpm * r.torque) / 9549, r.type === 'L' ? 1 : 0, r.type === 'H' ? 1 : 0,
    (r.wear * r.torque) / 1000];
}

// PRNG determinístico para divisão treino/teste reproduzível.
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

async function main() {
  // --- AI4I 2020 (UCI, CC BY 4.0) ---
  const zip = await download(AI4I_URL);
  const tmpZip = join(root, 'data/public-datasets/.ai4i-download.zip');
  mkdirSync(dirname(tmpZip), { recursive: true });
  writeFileSync(tmpZip, zip);
  const csv = execFileSync('unzip', ['-p', tmpZip, 'ai4i2020.csv'], { maxBuffer: 16 * 1024 * 1024 })
    .toString('utf8').replace(/^﻿/, '');
  const lines = csv.trim().split(/\r?\n/);
  const header = lines[0].split(',');
  const col = (name: string) => header.indexOf(name);
  const rows: Row[] = lines.slice(1).map((line) => {
    const c = line.split(',');
    const modes = ['TWF', 'HDF', 'PWF', 'OSF', 'RNF'].filter((m) => c[col(m)] === '1');
    return {
      type: c[col('Type')] as Row['type'],
      air: Number(c[col('Air temperature [K]')]),
      proc: Number(c[col('Process temperature [K]')]),
      rpm: Number(c[col('Rotational speed [rpm]')]),
      torque: Number(c[col('Torque [Nm]')]),
      wear: Number(c[col('Tool wear [min]')]),
      failure: Number(c[col('Machine failure')]),
      modes,
    };
  });
  console.log(`AI4I: ${rows.length} registros, ${rows.reduce((s, r) => s + r.failure, 0)} falhas`);

  // Divisão estratificada 80/20 determinística.
  const rand = mulberry32(42);
  const shuffled = rows.map((_, i) => i).sort(() => rand() - 0.5);
  const testSet = new Set<number>();
  for (const cls of [0, 1]) {
    shuffled.filter((i) => rows[i].failure === cls).forEach((i, k) => { if (k % 5 === 0) testSet.add(i); });
  }
  const train = shuffled.filter((i) => !testSet.has(i));
  const test = shuffled.filter((i) => testSet.has(i));

  const X = rows.map(features);
  const dims = X[0].length;
  const means = Array.from({ length: dims }, (_, j) => train.reduce((s, i) => s + X[i][j], 0) / train.length);
  const stdDevs = Array.from({ length: dims }, (_, j) =>
    Math.sqrt(train.reduce((s, i) => s + (X[i][j] - means[j]) ** 2, 0) / train.length) || 1);
  const norm = (i: number) => X[i].map((v, j) => (v - means[j]) / stdDevs[j]);

  // Regressão logística simples, explicável, sem dependência externa.
  const weights = new Array(dims).fill(0);
  const positives = train.filter((i) => rows[i].failure === 1).length;
  let bias = Math.log(positives / (train.length - positives));
  for (let epoch = 0; epoch < 300; epoch++) {
    const grad = new Array(dims).fill(0);
    let gradBias = 0;
    for (const i of train) {
      const x = norm(i);
      const p = 1 / (1 + Math.exp(-(bias + x.reduce((s, v, j) => s + weights[j] * v, 0))));
      const err = p - rows[i].failure;
      gradBias += err;
      x.forEach((v, j) => { grad[j] += err * v; });
    }
    bias -= 0.15 * (gradBias / train.length);
    weights.forEach((_, j) => { weights[j] -= 0.15 * (grad[j] / train.length + 0.001 * weights[j]); });
  }
  const prob = (i: number) => {
    const x = norm(i);
    return 1 / (1 + Math.exp(-(bias + x.reduce((s, v, j) => s + weights[j] * v, 0))));
  };
  const metricsAt = (ids: number[], threshold: number) => {
    let tp = 0, fp = 0, fn = 0, tn = 0;
    for (const i of ids) {
      const predicted = prob(i) >= threshold;
      if (predicted && rows[i].failure) tp++; else if (predicted) fp++;
      else if (rows[i].failure) fn++; else tn++;
    }
    const precision = tp / (tp + fp || 1);
    const recall = tp / (tp + fn || 1);
    const pos = ids.filter((i) => rows[i].failure).map(prob);
    const neg = ids.filter((i) => !rows[i].failure).map(prob);
    let aucPairs = 0;
    for (const p of pos) for (const n of neg) aucPairs += p > n ? 1 : p === n ? 0.5 : 0;
    return {
      threshold, tp, fp, fn, tn,
      precision: round(precision), recall: round(recall),
      f1: round((2 * precision * recall) / (precision + recall || 1)),
      accuracy: round((tp + tn) / ids.length),
      auc: round(aucPairs / (pos.length * neg.length)),
    };
  };
  const round = (n: number) => Math.round(n * 1000) / 1000;
  let best = metricsAt(train, 0.5);
  for (let t = 5; t < 80; t++) {
    const m = metricsAt(train, t / 100);
    if (m.f1 > best.f1) best = m;
  }
  const testMetrics = metricsAt(test, best.threshold);
  console.log('treino', best, '\nteste', testMetrics);

  const modeCounts: Record<string, number> = {};
  rows.forEach((r) => r.modes.forEach((m) => { modeCounts[m] = (modeCounts[m] || 0) + 1; }));
  const modeTotal = Object.values(modeCounts).reduce((s, v) => s + v, 0);
  const failureModeShares = Object.fromEntries(
    ['TWF', 'HDF', 'PWF', 'OSF', 'RNF'].map((m) => [m, round((modeCounts[m] || 0) / modeTotal)]),
  );

  // Exemplos reais do conjunto: falha com desgaste alto, falha por calor, caso normal.
  const pick = (pred: (r: Row) => boolean) =>
    rows.map((row, i) => ({ row, p: prob(i) })).filter(({ row }) => pred(row))
      .sort((a, b) => b.p - a.p)[0].row;
  const exampleRows = [
    { title: 'Ferramenta desgastada que falhou', row: pick((r) => r.failure === 1 && r.modes.includes('TWF')) },
    { title: 'Falha por dissipação de calor', row: pick((r) => r.failure === 1 && r.modes.includes('HDF')) },
    { title: 'Operação normal sem falha', row: rows.find((r) => r.failure === 0 && r.wear < 60)! },
  ];
  const examples = exampleRows.map(({ title, row }) => ({
    title,
    actualFailure: row.failure === 1,
    actualModes: row.modes,
    telemetry: {
      productType: row.type, airTemperatureK: row.air, processTemperatureK: row.proc,
      rotationalSpeedRpm: row.rpm, torqueNm: row.torque, toolWearMin: row.wear,
    },
  }));

  // --- MaintIE / MaintNorm (MIT): exemplos de texto de OS ---
  const textExamples: Array<{ source: string; text: string }> = [];
  try {
    const gold = JSON.parse((await download(MAINTIE_URL)).toString('utf8')) as Array<{ text: string }>;
    gold.filter((g) => /replace|repair|inspect|fault|leak|vibration/i.test(g.text))
      .slice(0, 6).forEach((g) => textExamples.push({ source: 'MaintIE (MIT)', text: g.text }));
    console.log(`MaintIE: ${gold.length} textos`);
  } catch (err) { console.warn('MaintIE indisponível:', String(err)); }
  try {
    const normText = (await download(MAINTNORM_URL)).toString('utf8');
    const sentences = normText.split(/\n\s*\n/).map((block) =>
      block.split('\n').map((l) => l.split('\t')[1] || '').join(' ').trim(),
    ).filter((s) => s.length > 15);
    sentences.slice(0, 6).forEach((text) => textExamples.push({ source: 'MaintNorm (MIT)', text }));
    console.log(`MaintNorm: ${sentences.length} textos de treino`);
  } catch (err) { console.warn('MaintNorm indisponível:', String(err)); }

  // --- NASA C-MAPSS: tentativa na fonte oficial, sem versionar bruto ---
  let nasaStatus = 'não incorporado';
  try {
    const res = await fetch(NASA_URL, { method: 'HEAD' });
    nasaStatus = res.ok
      ? 'disponível na fonte oficial, mas sem termos claros de redistribuição: usado só como referência de benchmark, nenhum dado bruto versionado'
      : `fonte oficial respondeu HTTP ${res.status} na importação; nenhum dado bruto incorporado`;
  } catch (err) {
    nasaStatus = `fonte oficial inacessível na importação (${String(err)}); nenhum dado bruto incorporado`;
  }
  console.log('NASA C-MAPSS:', nasaStatus);

  const model = {
    generatedAt: new Date().toISOString(),
    means: means.map(round), stdDevs: stdDevs.map(round),
    weights: weights.map((w) => Math.round(w * 10000) / 10000),
    bias: Math.round(bias * 10000) / 10000,
    alertThreshold: best.threshold,
    failureModeShares,
    metrics: {
      dataset: 'AI4I 2020 (sintético)', records: rows.length,
      failures: rows.reduce((s, r) => s + r.failure, 0),
      trainSize: train.length, testSize: test.length,
      train: best, test: testMetrics,
      note: 'Falha é rara (~3,4%): precisão baixa significa muitos alarmes falsos; AUC mede a separação de risco.',
    },
    sources: [
      { name: 'AI4I 2020 Predictive Maintenance Dataset', license: 'CC BY 4.0', attribution: 'AI4I 2020 Predictive Maintenance Dataset [Dataset]. (2020). UCI Machine Learning Repository. https://doi.org/10.24432/C5HS5C', use: 'treino/medição do risco e modos de falha (dado sintético de estudo)' },
      { name: 'MaintIE', license: 'MIT', attribution: 'NLP-TLP Group, MaintIE (LREC-Coling 2024), https://github.com/nlp-tlp/maintie', use: 'exemplos de texto de ordem de serviço para causa/solução' },
      { name: 'MaintNorm', license: 'MIT', attribution: 'Bikaun, Hodkiewicz & Liu (2024), MaintNorm, https://github.com/nlp-tlp/maintnorm', use: 'exemplos de texto de ordem de serviço para causa/solução' },
      { name: 'NASA C-MAPSS', license: 'dado público sem licença de redistribuição expressa localizada', attribution: 'Saxena & Goebel (2008), NASA Prognostics Center of Excellence', use: nasaStatus },
      { name: 'Microsoft Azure Predictive Maintenance', license: 'sem licença comercial/redistribuição clara', attribution: 'Microsoft', use: 'NÃO incorporado; só referência de estrutura (máquinas, telemetria, erros, manutenções, falhas)' },
    ],
    examples,
    textExamples,
    limits: [
      'AI4I é sintético e de fresadora: não prova desempenho em fábrica real nem em outro tipo de máquina.',
      'Precisão no teste é baixa (falha rara): alerta é triagem para inspeção, não certeza de quebra.',
      'Textos MaintIE/MaintNorm são de mineração, em inglês e abreviados: servem de exemplo, não de causa provável local.',
      'Nenhum dado de estudo entra no histórico de empresa cliente nem altera plano/OS sozinho.',
    ],
  };

  writeFileSync(join(root, 'backend/publicDatasetModel.ts'),
    `// Gerado por scripts/import-public-datasets.ts — não editar à mão.\n` +
    `// Fontes/licenças: data/public-datasets/README.md\n` +
    `export const PUBLIC_DATASET_MODEL = ${JSON.stringify(model, null, 2)} as const;\n`);

  // Amostra adaptada ao formato Disponzo (equipamento/OS de estudo).
  const sample = rows.filter((_, i) => i % 50 === 0).map((r, k) => ({
    studyId: `ESTUDO-AI4I-${k + 1}`,
    label: 'público/sintético de estudo',
    equipmentType: 'Fresadora (simulada)',
    productType: r.type,
    telemetry: { airTemperatureK: r.air, processTemperatureK: r.proc, rotationalSpeedRpm: r.rpm, torqueNm: r.torque, toolWearMin: r.wear },
    failure: r.failure === 1,
    failureModes: r.modes,
  }));
  writeFileSync(join(root, 'data/public-datasets/study-sample.json'), JSON.stringify({
    label: 'Amostra adaptada do AI4I 2020 (CC BY 4.0, UCI, DOI 10.24432/C5HS5C). Dado sintético de estudo, não é histórico de cliente.',
    records: sample,
  }, null, 2));
  console.log(`Amostra: ${sample.length} registros adaptados`);
}

main().catch((err) => { console.error(err); process.exit(1); });
