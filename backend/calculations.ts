import type {
  Part,
  PreventivePlan,
  StockMovement,
  WorkOrder,
  WorkOrderLaborLog,
} from './types.ts';

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

/**
 * Calcula automaticamente o custo de mão de obra, peças e custo total de uma OS.
 */
export function calculateWorkOrderCost(
  laborLogs: Pick<WorkOrderLaborLog, 'calculatedCost' | 'hours'>[],
  partMovements: Pick<StockMovement, 'movementType' | 'quantity' | 'unitCost'>[],
  thirdPartyCost: number,
): {
  laborCost: number;
  partsCost: number;
  thirdPartyCost: number;
  totalCost: number;
  actualHours: number;
} {
  const laborCost = round2(
    laborLogs.reduce((sum, l) => sum + Number(l.calculatedCost || 0), 0),
  );
  const actualHours = round2(
    laborLogs.reduce((sum, l) => sum + Number(l.hours || 0), 0),
  );

  const partsCost = round2(
    partMovements.reduce((sum, m) => {
      const value = Number(m.quantity || 0) * Number(m.unitCost || 0);
      if (m.movementType === 'saida_os') return sum + value;
      if (m.movementType === 'devolucao') return sum - value;
      return sum;
    }, 0),
  );

  const safePartsCost = Math.max(0, partsCost);
  const safeThirdParty = Math.max(0, round2(Number(thirdPartyCost || 0)));
  const totalCost = round2(laborCost + safePartsCost + safeThirdParty);

  return {
    laborCost,
    partsCost: safePartsCost,
    thirdPartyCost: safeThirdParty,
    totalCost,
    actualHours,
  };
}

/**
 * Regra de negócio obrigatória:
 * Toda OS concluída deve registrar: causa da falha, ação executada, tempo de parada e peças utilizadas
 * (ou confirmação explícita de que nenhum material foi consumido).
 */
export function validateWorkOrderCompletion(
  wo: Pick<WorkOrder, 'rootCause' | 'actionTaken' | 'downtimeHours' | 'noPartsUsedConfirmed'>,
  netPartsUsedCount: number,
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!wo.rootCause || !wo.rootCause.trim()) {
    errors.push('Informe a causa da falha antes de concluir a OS.');
  }
  if (!wo.actionTaken || !wo.actionTaken.trim()) {
    errors.push('Informe a ação executada antes de concluir a OS.');
  }
  if (
    wo.downtimeHours === undefined ||
    wo.downtimeHours === null ||
    Number.isNaN(Number(wo.downtimeHours)) ||
    Number(wo.downtimeHours) < 0
  ) {
    errors.push('Informe um tempo de máquina parada válido (em horas, >= 0).');
  }
  if (netPartsUsedCount <= 0 && !wo.noPartsUsedConfirmed) {
    errors.push(
      'Registre ao menos uma peça utilizada na OS ou marque a confirmação de execução sem consumo de peças.',
    );
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export interface ReliabilityMetrics {
  totalOperatingHours: number;
  failureCount: number;
  totalRepairHours: number;
  mtbf: number;
  mttr: number;
  availabilityPercent: number;
  preventiveCompliancePercent: number;
  emergencyCorrectivePercent: number;
  backlogHours: number;
  backlogCount: number;
  backlogAvgAgeDays: number;
}

/**
 * Fórmulas oficiais de confiabilidade:
 * MTBF = tempo total de operação ÷ número de falhas
 * MTTR = tempo total de reparo ÷ número de falhas
 * Disponibilidade = MTBF ÷ (MTBF + MTTR)
 */
export function calculateReliabilityMetrics(
  workOrders: WorkOrder[],
  preventivePlans: PreventivePlan[],
  totalOperatingHours: number,
  referenceDate: Date = new Date(),
): ReliabilityMetrics {
  const activeOrders = workOrders.filter((w) => !w.deletedAt && w.status !== 'cancelada');
  const failures = activeOrders.filter(
    (w) =>
      w.orderType === 'corretiva_emergencial' ||
      w.orderType === 'corretiva_planejada',
  );
  const completedFailures = failures.filter((w) => w.status === 'concluida');

  const failureCount = failures.length;
  const totalRepairHours = round2(
    completedFailures.reduce(
      (sum, w) => sum + Math.max(0, Number(w.downtimeHours || w.actualHours || 0)),
      0,
    ),
  );

  const safeOperatingHours = Math.max(0, totalOperatingHours);
  const effectiveRepairDenominator = completedFailures.length || failureCount;

  const mtbf =
    failureCount > 0 ? round2(safeOperatingHours / failureCount) : round2(safeOperatingHours);
  const mttr =
    effectiveRepairDenominator > 0
      ? round2(totalRepairHours / effectiveRepairDenominator)
      : 0;
  const availabilityPercent =
    mtbf + mttr > 0 ? round2((mtbf / (mtbf + mttr)) * 100) : 100;

  const preventiveOrders = activeOrders.filter((w) => w.orderType === 'preventiva');
  const preventiveDoneOnTime = preventiveOrders.filter(
    (w) =>
      w.status === 'concluida' &&
      (!w.completedAt || new Date(w.completedAt) <= new Date(w.dueDate)),
  ).length;
  const activePlans = preventivePlans.filter((p) => !p.deletedAt && p.active);
  const overduePlans = activePlans.filter(
    (p) => new Date(p.nextExecutionAt) < referenceDate,
  ).length;

  let preventiveCompliancePercent = 100;
  if (preventiveOrders.length > 0) {
    preventiveCompliancePercent = round2(
      (preventiveDoneOnTime / preventiveOrders.length) * 100,
    );
  } else if (activePlans.length > 0) {
    preventiveCompliancePercent = round2(
      ((activePlans.length - overduePlans) / activePlans.length) * 100,
    );
  }

  const emergencyCount = activeOrders.filter(
    (w) => w.orderType === 'corretiva_emergencial',
  ).length;
  const emergencyCorrectivePercent =
    activeOrders.length > 0
      ? round2((emergencyCount / activeOrders.length) * 100)
      : 0;

  const backlogOrders = activeOrders.filter(
    (w) => w.status !== 'concluida' && w.status !== 'cancelada',
  );
  const backlogCount = backlogOrders.length;
  const backlogHours = round2(
    backlogOrders.reduce((sum, w) => sum + Number(w.estimatedHours || 0), 0),
  );
  const backlogAvgAgeDays =
    backlogCount > 0
      ? round2(
          backlogOrders.reduce((sum, w) => {
            const ageMs = Math.max(
              0,
              referenceDate.getTime() - new Date(w.openedAt).getTime(),
            );
            return sum + ageMs / (1000 * 60 * 60 * 24);
          }, 0) / backlogCount,
        )
      : 0;

  return {
    totalOperatingHours: round2(safeOperatingHours),
    failureCount,
    totalRepairHours,
    mtbf,
    mttr,
    availabilityPercent,
    preventiveCompliancePercent,
    emergencyCorrectivePercent,
    backlogHours,
    backlogCount,
    backlogAvgAgeDays,
  };
}

/**
 * Classificação Curva ABC de peças baseada no valor anual/histórico de consumo + valor em estoque.
 */
export function calculateAbcClassification(
  parts: Part[],
  movements: StockMovement[],
): Array<{ partId: number; annualValue: number; sharePercent: number; abcClass: 'A' | 'B' | 'C' }> {
  const activeParts = parts.filter((p) => !p.deletedAt);
  const consumedByPart = new Map<number, number>();
  for (const m of movements) {
    if (m.movementType === 'saida_os') {
      consumedByPart.set(
        m.partId,
        (consumedByPart.get(m.partId) || 0) + Number(m.quantity) * Number(m.unitCost),
      );
    }
  }

  const scored = activeParts.map((p) => {
    const consumedVal = consumedByPart.get(p.id) || 0;
    const stockVal = Number(p.balance) * Number(p.unitCost);
    const annualValue = round2(consumedVal > 0 ? consumedVal * 2 + stockVal * 0.25 : stockVal + 0.01);
    return { partId: p.id, annualValue };
  });

  scored.sort((a, b) => b.annualValue - a.annualValue);
  const totalValue = scored.reduce((s, i) => s + i.annualValue, 0) || 1;

  let cumulative = 0;
  return scored.map((item) => {
    const sharePercent = round2((item.annualValue / totalValue) * 100);
    const prevCumulative = cumulative;
    cumulative += item.annualValue / totalValue;
    let abcClass: 'A' | 'B' | 'C' = 'C';
    if (prevCumulative < 0.8) {
      abcClass = 'A';
    } else if (prevCumulative < 0.95) {
      abcClass = 'B';
    }
    return {
      partId: item.partId,
      annualValue: item.annualValue,
      sharePercent,
      abcClass,
    };
  });
}

export function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(Number(value || 0));
}

export function formatDateBR(isoOrDate: string | Date | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return '—';
  const day = String(d.getUTCDate()).padStart(2, '0');
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const year = d.getUTCFullYear();
  return `${day}/${month}/${year}`;
}
