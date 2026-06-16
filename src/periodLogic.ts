export type PeriodStart = {
  id: string;
  dateISO: string;
  createdAt: string;
};

export type CycleStats = {
  averageCycleDays: number;
  nextPeriodDateISO: string;
  ovulationDateISO: string;
  basedOnCount: number;
};

export type TimelineItem =
  | { type: 'fold'; targetDateISO?: string }
  | { type: 'period' | 'today' | 'prediction' | 'ovulation' | 'default'; dateISO: string };

const DAY_MS = 24 * 60 * 60 * 1000;
const FALLBACK_CYCLE_DAYS = 28;
const LUTEAL_PHASE_DAYS = 14;

export function formatISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}

export function addPeriodStart(records: PeriodStart[], dateISO: string, now = new Date()): PeriodStart[] {
  if (records.some((record) => record.dateISO === dateISO)) {
    return sortRecords(records);
  }

  return sortRecords([
    ...records,
    {
      id: `period-${dateISO}`,
      dateISO,
      createdAt: now.toISOString(),
    },
  ]);
}

export function removePeriodStart(records: PeriodStart[], dateISO: string): PeriodStart[] {
  return records.filter((record) => record.dateISO !== dateISO);
}

export function calculateCycleStats(records: PeriodStart[]): CycleStats {
  const sorted = sortRecords(records);
  const latest = sorted.at(-1);

  if (!latest) {
    const today = formatISODate(new Date());
    const nextPeriodDateISO = addDays(today, FALLBACK_CYCLE_DAYS);

    return {
      averageCycleDays: FALLBACK_CYCLE_DAYS,
      basedOnCount: 0,
      nextPeriodDateISO,
      ovulationDateISO: addDays(nextPeriodDateISO, -LUTEAL_PHASE_DAYS),
    };
  }

  const recentIntervals = sorted
    .slice(-7)
    .map((record, index, slice) => {
      if (index === 0) return undefined;
      return diffDays(slice[index - 1].dateISO, record.dateISO);
    })
    .filter((days): days is number => typeof days === 'number' && days > 0);

  const averageCycleDays = recentIntervals.length
    ? Math.round(recentIntervals.reduce((sum, days) => sum + days, 0) / recentIntervals.length)
    : FALLBACK_CYCLE_DAYS;
  const nextPeriodDateISO = addDays(latest.dateISO, averageCycleDays);

  return {
    averageCycleDays,
    basedOnCount: recentIntervals.length,
    nextPeriodDateISO,
    ovulationDateISO: addDays(nextPeriodDateISO, -LUTEAL_PHASE_DAYS),
  };
}

export function getTimelineItems(records: PeriodStart[], todayISO = formatISODate(new Date())): TimelineItem[] {
  const sorted = sortRecords(records);
  const stats = calculateCycleStats(sorted);
  const latestPeriod = sorted.at(-1);
  const items: TimelineItem[] = [];

  if (latestPeriod) {
    items.push({ type: 'fold', targetDateISO: latestPeriod.dateISO });
    items.push({ type: 'period', dateISO: latestPeriod.dateISO });
  }

  items.push({ type: 'today', dateISO: todayISO });

  const futureMarkers = [
    { type: 'ovulation' as const, dateISO: stats.ovulationDateISO },
    { type: 'prediction' as const, dateISO: stats.nextPeriodDateISO },
  ]
    .filter((item) => item.dateISO >= todayISO)
    .filter((item) => item.dateISO !== todayISO)
    .sort((a, b) => a.dateISO.localeCompare(b.dateISO));

  return [...items, ...futureMarkers];
}

export function sortRecords(records: PeriodStart[]): PeriodStart[] {
  return [...records].sort((a, b) => a.dateISO.localeCompare(b.dateISO));
}

export function addDays(dateISO: string, amount: number): string {
  const date = parseLocalDate(dateISO);
  date.setDate(date.getDate() + amount);
  return formatISODate(date);
}

export function diffDays(fromDateISO: string, toDateISO: string): number {
  return Math.round((parseLocalDate(toDateISO).getTime() - parseLocalDate(fromDateISO).getTime()) / DAY_MS);
}

export function parseLocalDate(dateISO: string): Date {
  const [year, month, day] = dateISO.split('-').map(Number);
  return new Date(year, month - 1, day);
}
