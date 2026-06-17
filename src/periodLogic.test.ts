import { describe, expect, it } from 'vitest';
import {
  addPeriodStart,
  canCreatePeriodStart,
  calculateCycleStats,
  DEFAULT_SETTINGS,
  formatISODate,
  getActivePeriodStart,
  getCalendarMonthItems,
  getLedgerItems,
  getPeriodStartIntent,
  getWheelItems,
  movePeriodStart,
  normalizeSettings,
  normalizePeriodStarts,
  removePeriodStart,
  type PeriodStart,
  type UserSettings,
} from './periodLogic';

describe('period logic', () => {
  it('adds a period start once and keeps records sorted by date', () => {
    const records: PeriodStart[] = [{ id: 'old', dateISO: '2026-04-18', createdAt: '2026-04-18T08:00:00.000Z' }];

    const added = addPeriodStart(records, '2026-03-21', new Date('2026-03-21T09:00:00.000Z'));
    const duplicate = addPeriodStart(added, '2026-03-21', new Date('2026-03-21T10:00:00.000Z'));

    expect(duplicate.map((record) => record.dateISO)).toEqual(['2026-03-21', '2026-04-18']);
    expect(duplicate[0]).toEqual({
      id: 'period-2026-03-21',
      dateISO: '2026-03-21',
      createdAt: '2026-03-21T09:00:00.000Z',
    });
  });

  it('removes a period start by local ISO date', () => {
    const records: PeriodStart[] = [
      { id: 'a', dateISO: '2026-03-21', createdAt: '2026-03-21T09:00:00.000Z' },
      { id: 'b', dateISO: '2026-04-18', createdAt: '2026-04-18T09:00:00.000Z' },
    ];

    expect(removePeriodStart(records, '2026-03-21')).toEqual([
      { id: 'b', dateISO: '2026-04-18', createdAt: '2026-04-18T09:00:00.000Z' },
    ]);
  });

  it('does not create predictions before the first real period start', () => {
    expect(calculateCycleStats([], DEFAULT_SETTINGS)).toBeNull();
    expect(getLedgerItems([], DEFAULT_SETTINGS, '2026-06-16')).toEqual([
      { type: 'today', dateISO: '2026-06-16', isFuture: false, isRecordable: true },
    ]);
    expect(getCalendarMonthItems([], DEFAULT_SETTINGS, '2026-06-01', '2026-06-16').flatMap((day) => day.markers)).toEqual([]);
  });

  it('uses the expected period and ovulation formulas from the latest start date', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-01', createdAt: '2026-06-01T09:00:00.000Z' }];

    expect(calculateCycleStats(records, DEFAULT_SETTINGS)).toEqual({
      averageCycleDays: 28,
      basedOnCount: 0,
      nextPeriodDateISO: '2026-06-29',
      nextPeriodEndDateISO: '2026-07-03',
      ovulationDateISO: '2026-06-15',
      ovulationWindowStartDateISO: '2026-06-10',
      ovulationWindowEndDateISO: '2026-06-16',
      cycleLengthSource: 'auto',
    });
  });

  it('uses manual cycle override and custom period duration for predictions', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-05-17', createdAt: '2026-05-17T09:00:00.000Z' }];
    const settings: UserSettings = {
      periodDurationDays: 7,
      cycleLengthOverrideDays: 31,
      useAutoCycleLength: false,
      soundEnabled: false,
    };

    expect(calculateCycleStats(records, settings)).toEqual({
      averageCycleDays: 31,
      basedOnCount: 0,
      nextPeriodDateISO: '2026-06-17',
      nextPeriodEndDateISO: '2026-06-23',
      ovulationDateISO: '2026-06-03',
      ovulationWindowStartDateISO: '2026-05-29',
      ovulationWindowEndDateISO: '2026-06-04',
      cycleLengthSource: 'manual',
    });
  });

  it('normalizes settings while preserving reasonable user values', () => {
    expect(normalizeSettings({ periodDurationDays: 12, cycleLengthOverrideDays: 12, useAutoCycleLength: false })).toEqual({
      periodDurationDays: 10,
      cycleLengthOverrideDays: 21,
      useAutoCycleLength: false,
      soundEnabled: true,
    });
    expect(normalizeSettings({ periodDurationDays: 4, useAutoCycleLength: true, soundEnabled: false })).toEqual({
      periodDurationDays: 4,
      cycleLengthOverrideDays: undefined,
      useAutoCycleLength: true,
      soundEnabled: false,
    });
  });

  it('allows creating records for any past date or today, but never the future', () => {
    expect(canCreatePeriodStart('2026-06-16', '2026-06-16')).toBe(true);
    expect(canCreatePeriodStart('2021-01-01', '2026-06-16')).toBe(true);
    expect(canCreatePeriodStart('2026-06-17', '2026-06-16')).toBe(false);
  });

  it('moves a period start inside the 14-day correction window instead of adding a duplicate', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-04', createdAt: '2026-06-04T09:00:00.000Z' }];

    expect(getPeriodStartIntent(records, '2026-06-09', DEFAULT_SETTINGS, '2026-06-09')).toEqual({
      action: 'move',
      dateISO: '2026-06-09',
      fromDateISO: '2026-06-04',
      toDateISO: '2026-06-09',
    });

    const moved = movePeriodStart(records, '2026-06-04', '2026-06-09', new Date('2026-06-09T10:00:00.000Z'));

    expect(moved.map((record) => record.dateISO)).toEqual(['2026-06-09']);
    expect(moved[0]).toMatchObject({
      id: 'period-2026-06-09',
      dateISO: '2026-06-09',
      createdAt: '2026-06-09T10:00:00.000Z',
    });
  });

  it('creates a new period start once it is at least 15 days after an existing start', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-04', createdAt: '2026-06-04T09:00:00.000Z' }];

    expect(getPeriodStartIntent(records, '2026-06-19', DEFAULT_SETTINGS, '2026-06-19')).toEqual({
      action: 'create',
      dateISO: '2026-06-19',
    });
  });

  it('keeps exact recorded dates as a remove intent', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-15', createdAt: '2026-06-15T09:00:00.000Z' }];

    expect(getPeriodStartIntent(records, '2026-06-15', DEFAULT_SETTINGS, '2026-06-16')).toEqual({
      action: 'remove',
      dateISO: '2026-06-15',
    });
  });

  it('normalizes starts within 14 days so accidental short cycles do not pollute predictions', () => {
    const records: PeriodStart[] = [
      { id: 'a', dateISO: '2026-05-18', createdAt: '2026-05-18T09:00:00.000Z' },
      { id: 'b', dateISO: '2026-06-04', createdAt: '2026-06-04T09:00:00.000Z' },
      { id: 'c', dateISO: '2026-06-09', createdAt: '2026-06-09T09:00:00.000Z' },
    ];

    expect(normalizePeriodStarts(records, DEFAULT_SETTINGS).map((record) => record.dateISO)).toEqual(['2026-05-18', '2026-06-09']);
    expect(calculateCycleStats(records, DEFAULT_SETTINGS)?.averageCycleDays).toBe(22);
  });

  it('detects whether today is inside an active period window', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-15', createdAt: '2026-06-15T09:00:00.000Z' }];

    expect(getActivePeriodStart(records, DEFAULT_SETTINGS, '2026-06-16')?.dateISO).toBe('2026-06-15');
    expect(getActivePeriodStart(records, DEFAULT_SETTINGS, '2026-06-20')).toBeUndefined();
  });

  it('formats dates as local YYYY-MM-DD without UTC drift', () => {
    expect(formatISODate(new Date(2026, 5, 16, 23, 30))).toBe('2026-06-16');
  });

  it('builds a ledger in strict date order with only core nodes', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-15', createdAt: '2026-06-15T09:00:00.000Z' }];
    const items = getLedgerItems(records, DEFAULT_SETTINGS, '2026-06-16');

    expect(items.map((item) => [item.type, item.dateISO])).toEqual([
      ['period-start', '2026-06-15'],
      ['today', '2026-06-16'],
      ['period-end', '2026-06-19'],
      ['ovulation-day', '2026-06-29'],
      ['future-period-start', '2026-07-13'],
    ]);
    expect(items.filter((item) => item.type === 'future-period-start')).toHaveLength(1);
  });

  it('hides the expected end after it is no longer current', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-01', createdAt: '2026-06-01T09:00:00.000Z' }];
    const items = getLedgerItems(records, DEFAULT_SETTINGS, '2026-06-16');

    expect(items.map((item) => [item.type, item.dateISO])).toEqual(expect.arrayContaining([
      ['period-start', '2026-06-01'],
      ['today', '2026-06-16'],
      ['future-period-start', '2026-06-29'],
    ]));
    expect(items.some((item) => item.type === 'period-end')).toBe(false);
  });

  it('shows the current ovulation when it is today or in the future, otherwise the next future ovulation', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-01', createdAt: '2026-06-01T09:00:00.000Z' }];

    expect(getLedgerItems(records, DEFAULT_SETTINGS, '2026-06-10').map((item) => [item.type, item.dateISO])).toContainEqual([
      'ovulation-day',
      '2026-06-15',
    ]);
    expect(getLedgerItems(records, DEFAULT_SETTINGS, '2026-06-16').map((item) => [item.type, item.dateISO])).toContainEqual([
      'ovulation-day',
      '2026-07-13',
    ]);
  });

  it('shows the next expected ovulation in the ledger after the current cycle ovulation has passed', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-01', createdAt: '2026-06-01T09:00:00.000Z' }];
    const items = getLedgerItems(records, DEFAULT_SETTINGS, '2026-06-17');

    expect(items.map((item) => [item.type, item.dateISO])).toEqual([
      ['period-start', '2026-06-01'],
      ['today', '2026-06-17'],
      ['future-period-start', '2026-06-29'],
      ['ovulation-day', '2026-07-13'],
    ]);
  });

  it('annotates today instead of duplicating it when today is the ovulation day', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-01', createdAt: '2026-06-01T09:00:00.000Z' }];
    const items = getLedgerItems(records, DEFAULT_SETTINGS, '2026-06-15');

    expect(items.filter((item) => item.dateISO === '2026-06-15')).toHaveLength(1);
    expect(items.find((item) => item.dateISO === '2026-06-15')).toMatchObject({
      type: 'today',
      annotations: ['ovulation-day'],
    });
  });

  it('builds six visible wheel ticks with the selected date slightly below center', () => {
    const items = getWheelItems('2026-06-16', '2026-06-16');

    expect(items.map((item) => item.dateISO)).toEqual([
      '2026-06-13',
      '2026-06-14',
      '2026-06-15',
      '2026-06-16',
      '2026-06-17',
      '2026-06-18',
    ]);
    expect(items[3]).toMatchObject({ dateISO: '2026-06-16', isSelected: true, isRecordable: true });
    expect(items.slice(4).every((item) => item.isRecordable === false)).toBe(true);
  });

  it('keeps wheel dates recordable in the past and readonly in the future', () => {
    const items = getWheelItems('2026-06-10', '2026-06-16');
    const futureItems = getWheelItems('2026-06-18', '2026-06-16');

    expect(items.find((item) => item.dateISO === '2026-06-10')).toMatchObject({ isSelected: true, isRecordable: true });
    expect(futureItems.find((item) => item.dateISO === '2026-06-18')).toMatchObject({ isSelected: true, isRecordable: false });
  });

  it('marks real records, predicted period, ovulation window, and ovulation day in a calendar month', () => {
    const records: PeriodStart[] = [{ id: 'a', dateISO: '2026-06-01', createdAt: '2026-06-01T09:00:00.000Z' }];
    const month = getCalendarMonthItems(records, DEFAULT_SETTINGS, '2026-06-01', '2026-06-16');
    const byDate = new Map(month.map((day) => [day.dateISO, day]));

    expect(byDate.get('2026-06-01')?.markers).toContain('period-start');
    expect(byDate.get('2026-06-02')?.markers).toContain('period-active');
    expect(byDate.get('2026-06-05')?.markers).toEqual(expect.arrayContaining(['period-active', 'period-end']));
    expect(byDate.get('2026-06-10')?.markers).toContain('ovulation-window');
    expect(byDate.get('2026-06-15')?.markers).toEqual(expect.arrayContaining(['ovulation-window', 'ovulation-day']));
    expect(byDate.get('2026-06-16')?.markers).toContain('ovulation-window');
    expect(byDate.get('2026-06-29')?.markers).toContain('future-period-start');
    expect(byDate.get('2026-06-30')?.markers).toContain('future-period');
    expect(byDate.get('2026-07-03')?.markers).toEqual(expect.arrayContaining(['future-period', 'period-end']));
    expect(byDate.get('2026-06-17')).toMatchObject({ isFuture: true, isRecordable: false });
  });
});
