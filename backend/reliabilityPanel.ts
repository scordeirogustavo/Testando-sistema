import { calculateReliabilityMetrics, round2 } from './calculations.ts';
import { executionHours } from './features.ts';
import type { DatabaseState } from './types.ts';

const DAY = 86400000;
export function buildReliabilityPanel(db: DatabaseState, companyId: number, now = new Date()) {
  const assets = db.assets.filter((a) => !a.deletedAt && a.companyId === companyId && a.hierarchyLevel === 'maquina');
  const orders = db.workOrders.filter((w) => !w.deletedAt && w.companyId === companyId && w.status !== 'cancelada');
  const plans = db.preventivePlans.filter((p) => !p.deletedAt && p.companyId === companyId);
  const since90 = now.getTime() - 90 * DAY;
  const byAsset = assets.map((asset) => {
    const own = orders.filter((w) => w.assetId === asset.id);
    const recent = own.filter((w) => new Date(w.openedAt).getTime() >= since90);
    const failures = own.filter((w) => w.orderType?.includes('corretiva'));
    const metrics = calculateReliabilityMetrics(own, plans.filter((p) => p.assetId === asset.id),
      Math.max(120, Number(asset.operatingHours || 0) * 0.08), now);
    const completed = own.filter((w) => w.status === 'concluida');
    const onTime = completed.filter((w) => w.completedAt && new Date(w.completedAt) <= new Date(w.dueDate));
    const failuresByCode: Record<string, number> = {};
    for (const wo of failures) {
      const code = wo.failureCode || wo.failureMode || 'sem_codigo';
      failuresByCode[code] = (failuresByCode[code] ?? 0) + 1;
    }
    const recurring = recent.filter((w) => w.orderType?.includes('corretiva')).length;
    const criticality = String(asset.criticality || '').toLowerCase();
    const alert = recurring >= 3 || (criticality.includes('crit') && recurring >= 2)
      || own.reduce((sum,w)=>sum+Number(w.downtimeHours||0),0) >= 24;
    return {
      assetId: asset.id, tag: asset.tag, name: asset.name, criticality: asset.criticality,
      status: asset.status, mtbf: metrics.mtbf, mttr: metrics.mttr,
      availabilityPercent: metrics.availabilityPercent,
      failureCount: failures.length, failuresLast90Days: recurring,
      downtimeHours: round2(own.reduce((s, w) => s + Number(w.downtimeHours || 0), 0)),
      repairHours: round2(own.reduce((s, w) => s + executionHours(w), 0)),
      totalCost: round2(own.reduce((s, w) => s + Number(w.totalCost || 0), 0)),
      adherencePercent: completed.length ? round2(onTime.length / completed.length * 100) : 100,
      rescheduled: own.filter((w) => (w.rescheduleHistory ?? []).length > 0).length,
      failuresByCode,
      alert: alert ? {
        level: recurring >= 4 ? 'critico' : 'atencao',
        reason: recurring >= 2
          ? `${recurring} corretivas nos últimos 90 dias${criticality.includes('crit') ? ' em equipamento crítico' : ''}.`
          : 'Parada acumulada elevada.',
      } : null,
    };
  }).sort((a, b) => Number(Boolean(b.alert)) - Number(Boolean(a.alert)) || b.failuresLast90Days - a.failuresLast90Days || b.totalCost - a.totalCost);
  const failuresByCode: Record<string, number> = {};
  for (const row of byAsset) for (const [code, count] of Object.entries(row.failuresByCode)) {
    failuresByCode[code] = (failuresByCode[code] ?? 0) + count;
  }
  return {
    generatedAt: now.toISOString(),
    byAsset,
    criticalRecurring: byAsset.filter((a) => a.alert),
    failuresByCode: Object.entries(failuresByCode).map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count),
    totals: {
      assets: assets.length,
      downtimeHours: round2(byAsset.reduce((s, a) => s + a.downtimeHours, 0)),
      totalCost: round2(byAsset.reduce((s, a) => s + a.totalCost, 0)),
      alerts: byAsset.filter((a) => a.alert).length,
    },
  };
}
