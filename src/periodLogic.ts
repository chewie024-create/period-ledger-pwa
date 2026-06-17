export type PeriodStart = {
  id: string;
  dateISO: string;
  createdAt: string;
};

export type CycleStats = {
  averageCycleDays: number;
  nextPeriodDateISO: string;
  nextPeriodEndDateISO: string;
  ovulationDateISO: string;
  ovulationWindowStartDateISO: string;
  ovulationWindowEndDateISO: string;
  basedOnCount: number;
  cycleLengthSource: 'auto' | 'manual';
};

export type UserSettings = {
  periodDurationDays: number;
  cycleLengthOverrideDays?: number;
  useAutoCycleLength: boolean;
  soundEnabled: boolean;
};

export type FuturePrediction = {
  cycleIndex: number;
  periodStartDateISO: string;
  periodEndDateISO: string;
  ovulationDateISO: string;
  ovulationWindowStartDateISO: string;
  ovulationWindowEndDateISO: string;
};

export type LedgerItem = {
  type: 'period-start' | 'period-end' | 'today' | 'future-period-start' | 'ovulation-day';
  dateISO: string;
  isFuture: boolean;
  isRecordable: boolean;
  annotations?: CalendarMarker[];
};

export type PeriodStartIntent =
  | { action: 'create'; dateISO: string }
  | { action: 'remove'; dateISO: string }
  | { action: 'move'; dateISO: string; fromDateISO: string; toDateISO: string }
  | { action: 'readonly'; dateISO: string };

export type WheelItem = {
  dateISO: string;
  isSelected: boolean;
  isFuture: boolean;
  isRecordable: boolean;
};

export type CalendarMarker =
  | 'period-start'
  | 'period-active'
  | 'period-end'
  | 'future-period-start'
  | 'future-period'
  | 'ovulation-window'
  | 'ovulation-day';

export type CalendarDay = {
  dateISO: string;
  isCurrentMonth: boolean;
  isToday: boolean;
  isFuture: boolean;
  isRecordable: boolean;
  markers: CalendarMarker[];
};

export type TimelineItem = LedgerItem;

const DAY_MS = 24 * 60 * 60 * 1000;
const FALLBACK_CYCLE_DAYS = 28;
const LUTEAL_PHASE_DAYS = 14;
const OVULATION_WINDOW_BEFORE_DAYS = 5;
const OVULATION_WINDOW_AFTER_DAYS = 1;
const DEFAULT_PERIOD_DURATION_DAYS = 5;
const MIN_PERIOD_DURATION_DAYS = 2;
const MAX_PERIOD_DURATION_DAYS = 10;
const MIN_CYCLE_LENGTH_DAYS = 21;
const MAX_CYCLE_LENGTH_DAYS = 45;
const SAME_PERIOD_CORRECTION_DAYS = 14;
const WHEEL_VISIBLE_DAYS = 6;

export const DEFAULT_SETTINGS: UserSettings = {
  periodDurationDays: DEFAULT_PERIOD_DURATION_DAYS,
  cycleLengthOverrideDays: undefined,
  useAutoCycleLength: true,
  soundEnabled: true,
};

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
  return sortRecords(records.filter((record) => record.dateISO !== dateISO));
}

export function movePeriodStart(records: PeriodStart[], fromDateISO: string, toDateISO: string, now = new Date()): PeriodStart[] {
  if (fromDateISO === toDateISO) return sortRecords(records);

  return addPeriodStart(removePeriodStart(records, fromDateISO), toDateISO, now);
}

export function normalizePeriodStarts(records: PeriodStart[], settings: UserSettings = DEFAULT_SETTINGS): PeriodStart[] {
  const normalizedSettings = normalizeSettings(settings);
  const normalized: PeriodStart[] = [];

  for (const record of sortRecords(records)) {
    const overlappingIndex = normalized.findIndex((existing) => isWithinSamePeriodCorrectionWindow(existing.dateISO, record.dateISO));

    if (overlappingIndex >= 0) {
      normalized[overlappingIndex] = choosePreferredPeriodStart(normalized[overlappingIndex], record);
    } else {
      normalized.push(record);
    }
  }

  return sortRecords(normalized);
}

export function calculateCycleStats(records: PeriodStart[], settings: UserSettings = DEFAULT_SETTINGS): CycleStats | null {
  const sorted = normalizePeriodStarts(records, settings);
  const latest = sorted.at(-1);
  if (!latest) return null;

  const normalizedSettings = normalizeSettings(settings);
  const cycleInfo = resolveCycleLength(sorted, normalizedSettings);
  const nextPeriodDateISO = addDays(latest.dateISO, cycleInfo.cycleLength);
  const ovulationDateISO = addDays(nextPeriodDateISO, -LUTEAL_PHASE_DAYS);

  return {
    averageCycleDays: cycleInfo.cycleLength,
    basedOnCount: cycleInfo.basedOnCount,
    nextPeriodDateISO,
    nextPeriodEndDateISO: addDays(nextPeriodDateISO, normalizedSettings.periodDurationDays - 1),
    ovulationDateISO,
    ovulationWindowStartDateISO: addDays(ovulationDateISO, -OVULATION_WINDOW_BEFORE_DAYS),
    ovulationWindowEndDateISO: addDays(ovulationDateISO, OVULATION_WINDOW_AFTER_DAYS),
    cycleLengthSource: cycleInfo.source,
  };
}

export function normalizeSettings(settings: Partial<UserSettings> | undefined): UserSettings {
  const periodDurationDays = clampInteger(
    settings?.periodDurationDays ?? DEFAULT_PERIOD_DURATION_DAYS,
    MIN_PERIOD_DURATION_DAYS,
    MAX_PERIOD_DURATION_DAYS,
  );
  const useAutoCycleLength = settings?.useAutoCycleLength ?? true;
  const cycleLengthOverrideDays =
    settings?.cycleLengthOverrideDays === undefined
      ? undefined
      : clampInteger(settings.cycleLengthOverrideDays, MIN_CYCLE_LENGTH_DAYS, MAX_CYCLE_LENGTH_DAYS);

  return {
    periodDurationDays,
    cycleLengthOverrideDays: useAutoCycleLength ? undefined : cycleLengthOverrideDays ?? FALLBACK_CYCLE_DAYS,
    useAutoCycleLength,
    soundEnabled: settings?.soundEnabled ?? true,
  };
}

export function getFuturePredictions(
  records: PeriodStart[],
  settings: UserSettings = DEFAULT_SETTINGS,
  count = 1,
  fromDateISO?: string,
): FuturePrediction[] {
  const sorted = normalizePeriodStarts(records, settings);
  const normalizedSettings = normalizeSettings(settings);
  const stats = calculateCycleStats(sorted, normalizedSettings);
  if (!stats) return [];

  const latest = sorted.at(-1);
  if (!latest) return [];

  let nextStart = stats.nextPeriodDateISO;
  if (fromDateISO) {
    while (nextStart <= fromDateISO) {
      nextStart = addDays(nextStart, stats.averageCycleDays);
    }
  }

  return Array.from({ length: count }, (_, index) => {
    const periodStartDateISO = addDays(nextStart, index * stats.averageCycleDays);
    const ovulationDateISO = addDays(periodStartDateISO, -LUTEAL_PHASE_DAYS);

    return {
      cycleIndex: index + 1,
      periodStartDateISO,
      periodEndDateISO: addDays(periodStartDateISO, normalizedSettings.periodDurationDays - 1),
      ovulationDateISO,
      ovulationWindowStartDateISO: addDays(ovulationDateISO, -OVULATION_WINDOW_BEFORE_DAYS),
      ovulationWindowEndDateISO: addDays(ovulationDateISO, OVULATION_WINDOW_AFTER_DAYS),
    };
  });
}

export function canCreatePeriodStart(dateISO: string, todayISO = formatISODate(new Date())): boolean {
  return dateISO <= todayISO;
}

export function findOverlappingPeriodStart(
  records: PeriodStart[],
  dateISO: string,
  settings: UserSettings = DEFAULT_SETTINGS,
): PeriodStart | undefined {
  const normalizedSettings = normalizeSettings(settings);

  return normalizePeriodStarts(records, normalizedSettings)
    .filter((record) => record.dateISO !== dateISO)
    .find((record) => isWithinSamePeriodCorrectionWindow(record.dateISO, dateISO));
}

export function getPeriodStartIntent(
  records: PeriodStart[],
  dateISO: string,
  settings: UserSettings = DEFAULT_SETTINGS,
  todayISO = formatISODate(new Date()),
): PeriodStartIntent {
  if (!canCreatePeriodStart(dateISO, todayISO)) {
    return { action: 'readonly', dateISO };
  }

  const sorted = normalizePeriodStarts(records, settings);
  const exactRecord = sorted.find((record) => record.dateISO === dateISO);
  if (exactRecord) {
    return { action: 'remove', dateISO };
  }

  const overlapping = findOverlappingPeriodStart(sorted, dateISO, settings);
  if (overlapping) {
    return { action: 'move', dateISO, fromDateISO: overlapping.dateISO, toDateISO: dateISO };
  }

  return { action: 'create', dateISO };
}

export function getActivePeriodStart(
  records: PeriodStart[],
  settings: UserSettings = DEFAULT_SETTINGS,
  todayISO = formatISODate(new Date()),
): PeriodStart | undefined {
  const normalizedSettings = normalizeSettings(settings);

  return normalizePeriodStarts(records, normalizedSettings)
    .filter((record) => isWithinPeriodWindow(todayISO, record.dateISO, normalizedSettings.periodDurationDays))
    .at(-1);
}

export function getLedgerItems(records: PeriodStart[], settings: UserSettings = DEFAULT_SETTINGS, todayISO = formatISODate(new Date())): LedgerItem[] {
  const sorted = normalizePeriodStarts(records, settings);
  const normalizedSettings = normalizeSettings(settings);
  const latest = sorted.at(-1);

  if (!latest) {
    return [{ type: 'today', dateISO: todayISO, isFuture: false, isRecordable: true }];
  }

  const byDate = new Map<string, LedgerItem>();
  if (latest.dateISO === todayISO) {
    byDate.set(todayISO, { type: 'today', dateISO: todayISO, isFuture: false, isRecordable: true });
  } else {
    byDate.set(latest.dateISO, {
      type: 'period-start',
      dateISO: latest.dateISO,
      isFuture: latest.dateISO > todayISO,
      isRecordable: canCreatePeriodStart(latest.dateISO, todayISO),
    });
    byDate.set(todayISO, { type: 'today', dateISO: todayISO, isFuture: false, isRecordable: true });
  }

  const periodEndDateISO = addDays(latest.dateISO, normalizedSettings.periodDurationDays - 1);
  if (latest.dateISO <= todayISO && periodEndDateISO >= todayISO && periodEndDateISO !== todayISO) {
    byDate.set(periodEndDateISO, {
      type: 'period-end',
      dateISO: periodEndDateISO,
      isFuture: periodEndDateISO > todayISO,
      isRecordable: false,
    });
  }

  const stats = calculateCycleStats(sorted, normalizedSettings);
  if (stats) {
    let nextOvulationDateISO = stats.ovulationDateISO;
    while (nextOvulationDateISO < todayISO) {
      nextOvulationDateISO = addDays(nextOvulationDateISO, stats.averageCycleDays);
    }

    addLedgerItemOrAnnotation(byDate, {
      type: 'ovulation-day',
      dateISO: nextOvulationDateISO,
      isFuture: nextOvulationDateISO > todayISO,
      isRecordable: false,
    });

    addLedgerItemOrAnnotation(byDate, {
      type: 'future-period-start',
      dateISO: stats.nextPeriodDateISO,
      isFuture: stats.nextPeriodDateISO > todayISO,
      isRecordable: false,
    });
  }

  return [...byDate.values()].sort((a, b) => a.dateISO.localeCompare(b.dateISO));
}

export function getTimelineItems(records: PeriodStart[], settings: UserSettings = DEFAULT_SETTINGS, todayISO = formatISODate(new Date())): LedgerItem[] {
  return getLedgerItems(records, settings, todayISO);
}

export function getWheelItems(selectedDateISO: string, todayISO = formatISODate(new Date()), visibleDays = WHEEL_VISIBLE_DAYS): WheelItem[] {
  const selectedIndex = Math.min(visibleDays - 1, Math.max(0, Math.floor(visibleDays * 0.62)));
  const startDateISO = addDays(selectedDateISO, -selectedIndex);

  return Array.from({ length: visibleDays }, (_, index) => {
    const dateISO = addDays(startDateISO, index);

    return {
      dateISO,
      isSelected: dateISO === selectedDateISO,
      isFuture: dateISO > todayISO,
      isRecordable: canCreatePeriodStart(dateISO, todayISO),
    };
  });
}

export function getCalendarMonthItems(
  records: PeriodStart[],
  settings: UserSettings = DEFAULT_SETTINGS,
  monthDateISO = formatISODate(new Date()),
  todayISO = formatISODate(new Date()),
): CalendarDay[] {
  const normalizedSettings = normalizeSettings(settings);
  const normalizedRecords = normalizePeriodStarts(records, normalizedSettings);
  const monthDate = parseLocalDate(monthDateISO);
  const monthStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const monthEnd = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0);
  const gridStart = new Date(monthStart);
  const mondayOffset = (gridStart.getDay() + 6) % 7;
  gridStart.setDate(gridStart.getDate() - mondayOffset);

  const days = Array.from({ length: 42 }, (_, index) => {
    const current = new Date(gridStart);
    current.setDate(gridStart.getDate() + index);
    const dateISO = formatISODate(current);

    return {
      dateISO,
      isCurrentMonth: current.getMonth() === monthDate.getMonth(),
      isToday: dateISO === todayISO,
      isFuture: dateISO > todayISO,
      isRecordable: canCreatePeriodStart(dateISO, todayISO),
      markers: [] as CalendarMarker[],
    };
  });

  const byDate = new Map(days.map((day) => [day.dateISO, day]));
  for (const record of normalizedRecords) {
    addMarker(byDate, record.dateISO, 'period-start');
    const periodEndDateISO = addDays(record.dateISO, normalizedSettings.periodDurationDays - 1);
    for (let dateISO = addDays(record.dateISO, 1); dateISO <= periodEndDateISO; dateISO = addDays(dateISO, 1)) {
      addMarker(byDate, dateISO, 'period-active');
    }
    addMarker(byDate, periodEndDateISO, 'period-end');
  }

  const gridStartISO = formatISODate(gridStart);
  const gridEndISO = addDays(gridStartISO, 41);
  const predictions = getPredictionsForRange(normalizedRecords, normalizedSettings, gridStartISO, gridEndISO);
  for (const prediction of predictions) {
    addMarker(byDate, prediction.periodStartDateISO, 'future-period-start');
    for (let dateISO = addDays(prediction.periodStartDateISO, 1); dateISO <= prediction.periodEndDateISO; dateISO = addDays(dateISO, 1)) {
      addMarker(byDate, dateISO, 'future-period');
    }
    addMarker(byDate, prediction.periodEndDateISO, 'period-end');
    for (let dateISO = prediction.ovulationWindowStartDateISO; dateISO <= prediction.ovulationWindowEndDateISO; dateISO = addDays(dateISO, 1)) {
      addMarker(byDate, dateISO, 'ovulation-window');
    }
    addMarker(byDate, prediction.ovulationDateISO, 'ovulation-day');
  }

  return days;
}

function getPredictionsForRange(records: PeriodStart[], settings: UserSettings, rangeStartISO: string, rangeEndISO: string): FuturePrediction[] {
  const stats = calculateCycleStats(records, settings);
  if (!stats) return [];

  let periodStartDateISO = stats.nextPeriodDateISO;
  while (addDays(periodStartDateISO, OVULATION_WINDOW_AFTER_DAYS - LUTEAL_PHASE_DAYS) < rangeStartISO && periodStartDateISO < rangeStartISO) {
    periodStartDateISO = addDays(periodStartDateISO, stats.averageCycleDays);
  }

  const predictions: FuturePrediction[] = [];
  let cycleIndex = 1;
  while (addDays(periodStartDateISO, -LUTEAL_PHASE_DAYS - OVULATION_WINDOW_BEFORE_DAYS) <= rangeEndISO) {
    const ovulationDateISO = addDays(periodStartDateISO, -LUTEAL_PHASE_DAYS);
    predictions.push({
      cycleIndex,
      periodStartDateISO,
      periodEndDateISO: addDays(periodStartDateISO, settings.periodDurationDays - 1),
      ovulationDateISO,
      ovulationWindowStartDateISO: addDays(ovulationDateISO, -OVULATION_WINDOW_BEFORE_DAYS),
      ovulationWindowEndDateISO: addDays(ovulationDateISO, OVULATION_WINDOW_AFTER_DAYS),
    });
    periodStartDateISO = addDays(periodStartDateISO, stats.averageCycleDays);
    cycleIndex += 1;
    if (cycleIndex > 24) break;
  }

  return predictions;
}

function addMarker(byDate: Map<string, CalendarDay>, dateISO: string, marker: CalendarMarker) {
  const day = byDate.get(dateISO);
  if (!day || day.markers.includes(marker)) return;
  day.markers.push(marker);
}

function addLedgerItemOrAnnotation(byDate: Map<string, LedgerItem>, item: LedgerItem) {
  const existing = byDate.get(item.dateISO);

  if (!existing) {
    byDate.set(item.dateISO, item);
    return;
  }

  if (item.type === 'ovulation-day') {
    existing.annotations = addAnnotation(existing.annotations, 'ovulation-day');
  }
}

function addAnnotation(annotations: CalendarMarker[] | undefined, marker: CalendarMarker): CalendarMarker[] {
  if (annotations?.includes(marker)) return annotations;
  return [...(annotations ?? []), marker];
}

function isWithinSamePeriodCorrectionWindow(startA: string, startB: string): boolean {
  return Math.abs(diffDays(startA, startB)) <= SAME_PERIOD_CORRECTION_DAYS;
}

function isWithinPeriodWindow(dateISO: string, startDateISO: string, periodDurationDays: number): boolean {
  return dateISO >= startDateISO && dateISO <= addDays(startDateISO, periodDurationDays - 1);
}

function choosePreferredPeriodStart(current: PeriodStart, next: PeriodStart): PeriodStart {
  if (next.createdAt > current.createdAt) return next;
  if (next.createdAt < current.createdAt) return current;
  return next.dateISO >= current.dateISO ? next : current;
}

function resolveCycleLength(records: PeriodStart[], settings: UserSettings): { cycleLength: number; basedOnCount: number; source: 'auto' | 'manual' } {
  if (!settings.useAutoCycleLength && settings.cycleLengthOverrideDays) {
    return { cycleLength: settings.cycleLengthOverrideDays, basedOnCount: 0, source: 'manual' };
  }

  const recentIntervals = records
    .slice(-7)
    .map((record, index, slice) => {
      if (index === 0) return undefined;
      return diffDays(slice[index - 1].dateISO, record.dateISO);
    })
    .filter((days): days is number => typeof days === 'number' && days > 0);

  const cycleLength = recentIntervals.length
    ? Math.round(recentIntervals.reduce((sum, days) => sum + days, 0) / recentIntervals.length)
    : FALLBACK_CYCLE_DAYS;

  return {
    cycleLength,
    basedOnCount: recentIntervals.length,
    source: 'auto',
  };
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

function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}
