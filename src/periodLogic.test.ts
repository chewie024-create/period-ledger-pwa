import { describe, expect, it } from 'vitest';
import {
  addPeriodStart,
  calculateCycleStats,
  formatISODate,
  getTimelineItems,
  removePeriodStart,
  type PeriodStart,
} from './periodLogic';

describe('period logic', () => {
  it('adds a period start once and keeps records sorted by date', () => {
    const records: PeriodStart[] = [
      { id: 'old', dateISO: '2026-04-18', createdAt: '2026-04-18T08:00:00.000Z' },
    ];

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

  it('calculates next period and ovulation from recent average cycle length', () => {
    const records: PeriodStart[] = [
      { id: 'a', dateISO: '2026-03-21', createdAt: '2026-03-21T09:00:00.000Z' },
      { id: 'b', dateISO: '2026-04-18', createdAt: '2026-04-18T09:00:00.000Z' },
      { id: 'c', dateISO: '2026-05-17', createdAt: '2026-05-17T09:00:00.000Z' },
    ];

    expect(calculateCycleStats(records)).toEqual({
      averageCycleDays: 29,
      basedOnCount: 2,
      nextPeriodDateISO: '2026-06-15',
      ovulationDateISO: '2026-06-01',
    });
  });

  it('falls back to a 28 day cycle when there is only one record', () => {
    const records: PeriodStart[] = [
      { id: 'a', dateISO: '2026-05-17', createdAt: '2026-05-17T09:00:00.000Z' },
    ];

    expect(calculateCycleStats(records)).toMatchObject({
      averageCycleDays: 28,
      basedOnCount: 0,
      nextPeriodDateISO: '2026-06-14',
      ovulationDateISO: '2026-05-31',
    });
  });

  it('formats dates as local YYYY-MM-DD without UTC drift', () => {
    expect(formatISODate(new Date(2026, 5, 16, 23, 30))).toBe('2026-06-16');
  });

  it('builds a timeline with folded history, today, prediction, and ovulation markers', () => {
    const records: PeriodStart[] = [
      { id: 'a', dateISO: '2026-05-17', createdAt: '2026-05-17T09:00:00.000Z' },
    ];

    const items = getTimelineItems(records, '2026-05-30');

    expect(items.map((item) => item.type)).toEqual(['fold', 'period', 'today', 'ovulation', 'prediction']);
    expect(items.find((item) => item.type === 'period')).toMatchObject({ dateISO: '2026-05-17' });
    expect(items.find((item) => item.type === 'today')).toMatchObject({ dateISO: '2026-05-30' });
    expect(items.find((item) => item.type === 'prediction')).toMatchObject({ dateISO: '2026-06-14' });
  });
});
