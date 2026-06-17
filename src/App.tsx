import { type RefObject, useEffect, useMemo, useRef, useState } from 'react';
import {
  TICK_THRESHOLD,
  createMechanicalFeedbackEngine,
  createScrollTickTracker,
  type MechanicalFeedbackEngine,
  type ScrollTickTracker,
} from './mechanicalFeedback';
import {
  addDays,
  addPeriodStart,
  canCreatePeriodStart,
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
  parseLocalDate,
  removePeriodStart,
  sortRecords,
  type CalendarDay,
  type LedgerItem,
  type PeriodStart,
  type PeriodStartIntent,
  type UserSettings,
  type WheelItem,
} from './periodLogic';

const RECORDS_STORAGE_KEY = 'period-ledger:v1:period-starts';
const SETTINGS_STORAGE_KEY = 'period-ledger:v1:settings';
const CONFIRM_TIMEOUT_MS = 3000;

type ConfirmState = {
  dateISO: string;
  action: 'log' | 'remove';
} | {
  dateISO: string;
  action: 'move';
  fromDateISO: string;
  toDateISO: string;
};

type ActiveView = 'ledger' | 'calendar';
type AxisPillState = 'hidden' | 'visible-top' | 'visible-bottom';

export function App() {
  const todayISO = formatISODate(new Date());
  const surfaceRef = useRef<HTMLElement | null>(null);
  const [activeView, setActiveView] = useState<ActiveView>('ledger');
  const [records, setRecords] = useState<PeriodStart[]>(() => loadRecords());
  const [settings, setSettings] = useState<UserSettings>(() => loadSettings());
  const [confirming, setConfirming] = useState<ConfirmState | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeDate, setNoticeDate] = useState('');
  const [wheelSelectedDate, setWheelSelectedDate] = useState(todayISO);
  const [calendarMonthISO, setCalendarMonthISO] = useState(startOfMonth(todayISO));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [axisPill, setAxisPill] = useState<AxisPillState>('hidden');

  const sortedRecords = useMemo(() => normalizePeriodStarts(records, settings), [records, settings]);
  const ledgerItems = useMemo(() => getLedgerItems(sortedRecords, settings, todayISO), [settings, sortedRecords, todayISO]);
  const wheelItems = useMemo(() => getWheelItems(wheelSelectedDate, todayISO), [todayISO, wheelSelectedDate]);
  const calendarDays = useMemo(
    () => getCalendarMonthItems(sortedRecords, settings, calendarMonthISO, todayISO),
    [calendarMonthISO, settings, sortedRecords, todayISO],
  );
  const activePeriodStart = useMemo(() => getActivePeriodStart(sortedRecords, settings, todayISO), [settings, sortedRecords, todayISO]);

  useMechanicalScrollFeedback(surfaceRef, settings.soundEnabled, activeView === 'ledger');

  useEffect(() => {
    localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(sortedRecords));
  }, [sortedRecords]);

  useEffect(() => {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  }, [settings]);

  useEffect(() => {
    if (!confirming) return undefined;
    const timer = window.setTimeout(() => setConfirming(null), CONFIRM_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => {
      setNotice('');
      setNoticeDate('');
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || activeView !== 'ledger') {
      setAxisPill('hidden');
      return undefined;
    }

    if (sortedRecords.length === 0) {
      if (wheelSelectedDate === todayISO) {
        setAxisPill('hidden');
      } else {
        setAxisPill(wheelSelectedDate < todayISO ? 'visible-bottom' : 'visible-top');
      }

      return undefined;
    }

    const todayNode = surface.querySelector<HTMLElement>('#node-today');
    if (!todayNode) {
      setAxisPill('hidden');
      return undefined;
    }

    const updateAxisPill = () => {
      const nodeRect = todayNode.getBoundingClientRect();
      const surfaceRect = surface.getBoundingClientRect();
      const topLimit = surfaceRect.top + 76;
      const bottomLimit = surfaceRect.bottom - 42;

      if (nodeRect.bottom < topLimit) {
        setAxisPill('visible-top');
      } else if (nodeRect.top > bottomLimit) {
        setAxisPill('visible-bottom');
      } else {
        setAxisPill('hidden');
      }
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setAxisPill('hidden');
        } else {
          updateAxisPill();
        }
      },
      { root: surface, threshold: 0.15 },
    );

    observer.observe(todayNode);
    surface.addEventListener('scroll', updateAxisPill, { passive: true });
    updateAxisPill();

    return () => {
      observer.disconnect();
      surface.removeEventListener('scroll', updateAxisPill);
    };
  }, [activeView, sortedRecords.length, todayISO, wheelSelectedDate]);

  function updateSettings(nextSettings: Partial<UserSettings>) {
    setSettings((current) => normalizeSettings({ ...current, ...nextSettings }));
  }

  function switchView(view: ActiveView) {
    setActiveView(view);
    setConfirming(null);
    setNotice('');
    setNoticeDate('');
    vibrate(15);
  }

  function shiftWheel(days: number) {
    setWheelSelectedDate((current) => addDays(current, days));
    setConfirming(null);
    setNotice('');
    setNoticeDate('');
    vibrate(8);
  }

  function handleDateIntent(dateISO: string, isRecordable = canCreatePeriodStart(dateISO, todayISO)) {
    const intent = getPeriodStartIntent(sortedRecords, dateISO, settings, todayISO);

    if (intent.action === 'readonly' || !isRecordable) {
      setNotice('未来日期只用于查看');
      setNoticeDate(dateISO);
      vibrate(8);
      return;
    }

    const nextConfirm = confirmStateFromIntent(intent);
    if (isSameConfirmState(confirming, nextConfirm)) {
      if (intent.action === 'remove') {
        setRecords(removePeriodStart(sortedRecords, intent.dateISO));
        setNotice('已取消记录');
        setNoticeDate(intent.dateISO);
        vibrate(35);
      } else if (intent.action === 'move') {
        setRecords(movePeriodStart(sortedRecords, intent.fromDateISO, intent.toDateISO));
        setNotice('已改为开始日');
        setNoticeDate(intent.toDateISO);
        vibrate([16, 24, 45]);
      } else {
        setRecords(addPeriodStart(sortedRecords, intent.dateISO));
        setNotice('已记录经期开始');
        setNoticeDate(intent.dateISO);
        vibrate([16, 28, 55]);
      }
      setConfirming(null);
      return;
    }

    setConfirming(nextConfirm);
    vibrate(12);
  }

  function handleReturnToday() {
    setConfirming(null);
    setNotice('');
    setNoticeDate('');
    setAxisPill('hidden');
    vibrate(10);

    if (sortedRecords.length === 0) {
      setWheelSelectedDate(todayISO);
      return;
    }

    window.requestAnimationFrame(() => {
      const todayNode = surfaceRef.current?.querySelector<HTMLElement>(`[data-date="${todayISO}"]`);
      todayNode?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }

  return (
    <main className="app-shell">
      <section className="surface" ref={surfaceRef} aria-label="经期账本">
        <header className="view-switch" aria-label="视图切换">
          <button className={activeView === 'ledger' ? 'active' : ''} type="button" onClick={() => switchView('ledger')}>
            账本
          </button>
          <button className={activeView === 'calendar' ? 'active' : ''} type="button" onClick={() => switchView('calendar')}>
            日历
          </button>
        </header>

        {activeView === 'ledger' && axisPill !== 'hidden' ? (
          <button className={`axis-pill ${axisPill}`} type="button" onClick={handleReturnToday} aria-label="回到今天">
            {axisPill === 'visible-top' ? '↑ 今天' : '↓ 今天'}
          </button>
        ) : null}

        {activeView === 'ledger' ? (
          sortedRecords.length === 0 ? (
            <EmptyWheel
              items={wheelItems}
              confirming={confirming}
              notice={notice}
              noticeDate={noticeDate}
              onShift={shiftWheel}
              todayISO={todayISO}
              onSelect={(dateISO, isRecordable) => {
                setWheelSelectedDate(dateISO);
                handleDateIntent(dateISO, isRecordable);
              }}
            />
          ) : (
            <LedgerView
              items={ledgerItems}
              records={sortedRecords}
              settings={settings}
              todayISO={todayISO}
              activePeriodStart={activePeriodStart}
              confirming={confirming}
              notice={notice}
              noticeDate={noticeDate}
              onSelect={(item) => handleDateIntent(item.dateISO, item.isRecordable)}
            />
          )
        ) : (
          <CalendarView
            days={calendarDays}
            monthISO={calendarMonthISO}
            records={sortedRecords}
            settings={settings}
            settingsOpen={settingsOpen}
            confirming={confirming}
            notice={notice}
            noticeDate={noticeDate}
            todayISO={todayISO}
            onMonthShift={(amount) => setCalendarMonthISO((current) => startOfMonth(addMonths(current, amount)))}
            onToggleSettings={() => setSettingsOpen((open) => !open)}
            onSettingsChange={updateSettings}
            onSelectDay={(day) => handleDateIntent(day.dateISO, day.isRecordable)}
          />
        )}
      </section>
    </main>
  );
}

type EmptyWheelProps = {
  items: WheelItem[];
  confirming: ConfirmState | null;
  notice: string;
  noticeDate: string;
  todayISO: string;
  onShift: (days: number) => void;
  onSelect: (dateISO: string, isRecordable: boolean) => void;
};

function EmptyWheel({ items, confirming, notice, noticeDate, todayISO, onShift, onSelect }: EmptyWheelProps) {
  return (
    <div
      className="wheel-stage"
      onWheel={(event) => {
        event.preventDefault();
        onShift(event.deltaY > 0 ? 1 : -1);
      }}
    >
      <div className="wheel-track" aria-label="选择第一次经期开始日">
        {items.map((item) => {
          const date = parseLocalDate(item.dateISO);
          const isConfirming = confirming?.dateISO === item.dateISO;

          return (
            <button
              className={`wheel-tick ${item.isSelected ? 'selected' : ''} ${item.isFuture ? 'future' : ''} ${isConfirming ? 'confirming' : ''}`}
              type="button"
              key={item.dateISO}
              id={item.dateISO === todayISO ? 'node-today' : undefined}
              data-date={item.dateISO}
              onClick={() => onSelect(item.dateISO, item.isRecordable)}
            >
              <span className="wheel-day">{date.getDate()}</span>
              <span className="wheel-month">{date.getMonth() + 1}月</span>
              {isConfirming ? <span className="wheel-confirm">再点记录经期开始</span> : null}
              {noticeDate === item.dateISO && notice ? <span className="wheel-confirm notice">{notice}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type LedgerViewProps = {
  items: LedgerItem[];
  records: PeriodStart[];
  settings: UserSettings;
  todayISO: string;
  activePeriodStart?: PeriodStart;
  confirming: ConfirmState | null;
  notice: string;
  noticeDate: string;
  onSelect: (item: LedgerItem) => void;
};

function LedgerView({ items, records, settings, todayISO, activePeriodStart, confirming, notice, noticeDate, onSelect }: LedgerViewProps) {
  return (
    <div className="timeline" aria-live="polite">
      {items.map((item) => (
        <DayNode
          item={item}
          key={`${item.type}-${item.dateISO}`}
          settings={settings}
          isLogged={records.some((record) => record.dateISO === item.dateISO)}
          activePeriodStart={activePeriodStart}
          confirming={confirming}
          notice={notice}
          noticeDate={noticeDate}
          todayISO={todayISO}
          onTap={() => onSelect(item)}
        />
      ))}
    </div>
  );
}

function useMechanicalScrollFeedback(surfaceRef: RefObject<HTMLElement | null>, soundEnabled: boolean, enabled: boolean) {
  const engineRef = useRef<MechanicalFeedbackEngine | null>(null);
  const trackerRef = useRef<ScrollTickTracker | null>(null);

  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) return undefined;

    const unlockFeedback = () => {
      engineRef.current ??= createMechanicalFeedbackEngine();
      engineRef.current.unlock();
    };

    surface.addEventListener('pointerdown', unlockFeedback, { capture: true, passive: true });
    surface.addEventListener('click', unlockFeedback, { capture: true, passive: true });
    surface.addEventListener('keydown', unlockFeedback, { capture: true });

    return () => {
      surface.removeEventListener('pointerdown', unlockFeedback, true);
      surface.removeEventListener('click', unlockFeedback, true);
      surface.removeEventListener('keydown', unlockFeedback, true);
    };
  }, [surfaceRef]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !enabled) return undefined;

    const tracker = trackerRef.current ?? createScrollTickTracker(TICK_THRESHOLD);
    trackerRef.current = tracker;
    tracker.reset(surface.scrollTop);

    const handleScroll = () => {
      const tickCount = tracker.update(surface.scrollTop);
      if (tickCount === 0) return;

      engineRef.current ??= createMechanicalFeedbackEngine();
      for (let tickIndex = 0; tickIndex < tickCount; tickIndex += 1) {
        engineRef.current.tick(soundEnabled);
      }
    };

    surface.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      surface.removeEventListener('scroll', handleScroll);
    };
  }, [enabled, soundEnabled, surfaceRef]);
}

type DayNodeProps = {
  item: LedgerItem;
  settings: UserSettings;
  isLogged: boolean;
  activePeriodStart?: PeriodStart;
  confirming: ConfirmState | null;
  notice: string;
  noticeDate: string;
  todayISO: string;
  onTap: () => void;
};

function DayNode({ item, settings, isLogged, activePeriodStart, confirming, notice, noticeDate, todayISO, onTap }: DayNodeProps) {
  const date = parseLocalDate(item.dateISO);
  const confirmMessage =
    confirming?.dateISO === item.dateISO
      ? confirming.action === 'remove'
        ? '再点取消记录'
        : confirming.action === 'move'
          ? '再点改为开始日'
          : '再点记录经期开始'
      : null;
  const labels = getNodeLabels(item, settings, isLogged, todayISO, activePeriodStart);
  const classes = [
    'day-node',
    item.type === 'today' ? 'today' : '',
    item.type === 'future-period-start' ? 'prediction' : '',
    item.type === 'ovulation-day' ? 'ovulation-ledger' : '',
    item.type === 'period-end' ? 'predicted-end' : '',
    isLogged ? 'stamp-active' : '',
    item.isFuture ? 'readonly-future' : '',
    confirmMessage ? 'confirming' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button className={classes} type="button" onClick={onTap} data-date={item.dateISO} id={item.type === 'today' ? 'node-today' : undefined}>
      <span className="date-box">
        <span className="date-num">{date.getDate()}</span>
        {item.type === 'ovulation-day' ? <span className="ovulation-mark">✧</span> : null}
        <span className="date-month">{date.getMonth() + 1}月</span>
      </span>

      <span className="marginalia-stack" aria-hidden="true">
        {labels.primary ? <span className="primary">{labels.primary}</span> : null}
        {labels.secondary ? <span className={`secondary ${labels.secondaryTone === 'sage' ? 'sage' : ''}`}>{labels.secondary}</span> : null}
        {labels.tertiary ? <span className={`secondary ${labels.tertiaryTone === 'sage' ? 'sage' : ''}`}>{labels.tertiary}</span> : null}
        {confirmMessage ? <span className="confirm-note">{confirmMessage}</span> : null}
        {noticeDate === item.dateISO && notice ? <span className="confirm-note">{notice}</span> : null}
      </span>
    </button>
  );
}

type CalendarViewProps = {
  days: CalendarDay[];
  monthISO: string;
  records: PeriodStart[];
  settings: UserSettings;
  settingsOpen: boolean;
  confirming: ConfirmState | null;
  notice: string;
  noticeDate: string;
  todayISO: string;
  onMonthShift: (amount: number) => void;
  onToggleSettings: () => void;
  onSettingsChange: (settings: Partial<UserSettings>) => void;
  onSelectDay: (day: CalendarDay) => void;
};

function CalendarView({
  days,
  monthISO,
  records,
  settings,
  settingsOpen,
  confirming,
  notice,
  noticeDate,
  todayISO,
  onMonthShift,
  onToggleSettings,
  onSettingsChange,
  onSelectDay,
}: CalendarViewProps) {
  const monthDate = parseLocalDate(monthISO);

  return (
    <div className="calendar-view">
      <div className="calendar-topline">
        <button className="icon-button" type="button" onClick={() => onMonthShift(-1)} aria-label="上个月">
          ‹
        </button>
        <div className="calendar-title">
          <span>{monthDate.getFullYear()}</span>
          <strong>{monthDate.getMonth() + 1}月</strong>
        </div>
        <button className="icon-button" type="button" onClick={() => onMonthShift(1)} aria-label="下个月">
          ›
        </button>
        <button className={`settings-link ${settingsOpen ? 'active' : ''}`} type="button" onClick={onToggleSettings}>
          设置
        </button>
      </div>

      {settingsOpen ? <SettingsPanel settings={settings} onChange={onSettingsChange} /> : null}

      <div className="weekdays" aria-hidden="true">
        {['一', '二', '三', '四', '五', '六', '日'].map((day) => (
          <span key={day}>{day}</span>
        ))}
      </div>

      <div className="calendar-grid">
        {days.map((day) => {
          const date = parseLocalDate(day.dateISO);
          const isLogged = records.some((record) => record.dateISO === day.dateISO);
          const isConfirming = confirming?.dateISO === day.dateISO;
          const isPeriodActive = day.markers.includes('period-active');
          const isPredictedPeriod = day.markers.includes('future-period-start') || day.markers.includes('future-period');
          const classes = [
            'calendar-day',
            day.isCurrentMonth ? '' : 'outside',
            day.isToday ? 'today' : '',
            day.isFuture ? 'future' : '',
            isLogged ? 'logged' : '',
            isPeriodActive ? 'period-active' : '',
            isPredictedPeriod ? 'predicted-period' : '',
            day.markers.includes('ovulation-window') ? 'ovulation-window' : '',
            day.markers.includes('ovulation-day') ? 'ovulation-day' : '',
            isConfirming ? 'confirming' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button className={classes} type="button" key={day.dateISO} onClick={() => onSelectDay(day)}>
              <span className="calendar-number">{date.getDate()}</span>
              <span className="calendar-marks" aria-hidden="true">
                {day.markers.map((marker) => (
                  <span className={`mark ${marker}`} key={marker} />
                ))}
              </span>
              {isConfirming ? (
                <span className="calendar-confirm">{confirming?.action === 'remove' ? '取消' : confirming?.action === 'move' ? '改为开始' : '记录'}</span>
              ) : null}
              {noticeDate === day.dateISO && notice ? <span className="calendar-confirm notice">{notice}</span> : null}
            </button>
          );
        })}
      </div>

      <div className="calendar-legend" aria-label="日历标记说明">
        <span className="legend-text stamp">经期开始</span>
        <span className="legend-text period">预计经期</span>
        <span className="legend-text ovulation">排卵期</span>
      </div>
    </div>
  );
}

function SettingsPanel({ settings, onChange }: { settings: UserSettings; onChange: (settings: Partial<UserSettings>) => void }) {
  return (
    <section className="settings-panel" aria-label="日历设置">
      <div className="setting-row">
        <span>经期通常</span>
        <Stepper
          value={settings.periodDurationDays}
          suffix="天"
          min={2}
          max={10}
          onChange={(periodDurationDays) => onChange({ periodDurationDays })}
        />
      </div>
      <div className="setting-row">
        <span>周期</span>
        <button
          className="text-toggle"
          type="button"
          onClick={() =>
            onChange({
              useAutoCycleLength: !settings.useAutoCycleLength,
              cycleLengthOverrideDays: settings.cycleLengthOverrideDays ?? 28,
            })
          }
        >
          {settings.useAutoCycleLength ? '自动平均' : '手动周期'}
        </button>
      </div>
      {!settings.useAutoCycleLength ? (
        <div className="setting-row">
          <span>周期天数</span>
          <Stepper
            value={settings.cycleLengthOverrideDays ?? 28}
            suffix="天"
            min={21}
            max={45}
            onChange={(cycleLengthOverrideDays) => onChange({ cycleLengthOverrideDays, useAutoCycleLength: false })}
          />
        </div>
      ) : null}
      <label className="setting-row sound-row">
        <span>转盘声音</span>
        <input type="checkbox" checked={settings.soundEnabled} onChange={(event) => onChange({ soundEnabled: event.target.checked })} />
      </label>
    </section>
  );
}

function Stepper({ value, suffix, min, max, onChange }: { value: number; suffix: string; min: number; max: number; onChange: (value: number) => void }) {
  return (
    <span className="stepper">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} aria-label="减少">
        −
      </button>
      <strong>
        {value} {suffix}
      </strong>
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} aria-label="增加">
        +
      </button>
    </span>
  );
}

function loadRecords(): PeriodStart[] {
  try {
    const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return sortRecords(
      parsed.filter(
        (record): record is PeriodStart =>
          typeof record?.id === 'string' && typeof record?.dateISO === 'string' && typeof record?.createdAt === 'string',
      ),
    );
  } catch {
    return [];
  }
}

function loadSettings(): UserSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    return normalizeSettings(raw ? JSON.parse(raw) : DEFAULT_SETTINGS);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function confirmStateFromIntent(intent: Exclude<PeriodStartIntent, { action: 'readonly' }>): ConfirmState {
  if (intent.action === 'remove') {
    return { dateISO: intent.dateISO, action: 'remove' };
  }

  if (intent.action === 'move') {
    return {
      dateISO: intent.toDateISO,
      action: 'move',
      fromDateISO: intent.fromDateISO,
      toDateISO: intent.toDateISO,
    };
  }

  return { dateISO: intent.dateISO, action: 'log' };
}

function isSameConfirmState(current: ConfirmState | null, next: ConfirmState): boolean {
  if (!current || current.action !== next.action || current.dateISO !== next.dateISO) return false;
  if (current.action === 'move' && next.action === 'move') {
    return current.fromDateISO === next.fromDateISO && current.toDateISO === next.toDateISO;
  }

  return true;
}

function getNodeLabels(
  item: LedgerItem,
  settings: UserSettings,
  isLogged: boolean,
  todayISO: string,
  activePeriodStart?: PeriodStart,
): { primary?: string; secondary?: string; tertiary?: string; secondaryTone?: 'sage'; tertiaryTone?: 'sage' } {
  const hasOvulationNote = item.annotations?.includes('ovulation-day');

  if (item.type === 'today') {
    if (isLogged) {
      return {
        primary: '今天 · 经期开始',
        secondary: endText(addDays(item.dateISO, settings.periodDurationDays - 1), todayISO),
        tertiary: hasOvulationNote ? '预计排卵日' : undefined,
        tertiaryTone: hasOvulationNote ? 'sage' : undefined,
      };
    }

    if (activePeriodStart) {
      return {
        primary: '今天 · 正在经期',
        secondary: endText(addDays(activePeriodStart.dateISO, settings.periodDurationDays - 1), todayISO),
        tertiary: hasOvulationNote ? '预计排卵日' : undefined,
        tertiaryTone: hasOvulationNote ? 'sage' : undefined,
      };
    }

    return {
      primary: '今天',
      secondary: hasOvulationNote ? '预计排卵日' : undefined,
      secondaryTone: hasOvulationNote ? 'sage' : undefined,
    };
  }

  if (isLogged || item.type === 'period-start') {
    return {
      primary: '经期开始',
      secondary: `预计 ${formatMonthDay(addDays(item.dateISO, settings.periodDurationDays - 1))} 结束`,
    };
  }

  if (item.type === 'future-period-start') {
    return { secondary: '预计经期', secondaryTone: 'sage' };
  }

  if (item.type === 'ovulation-day') {
    return { secondary: '预计排卵日', secondaryTone: 'sage' };
  }

  if (item.type === 'period-end') {
    return { secondary: '预计结束' };
  }

  return {};
}

function endText(endDateISO: string, todayISO: string): string {
  const diff = diffInDays(todayISO, endDateISO);

  if (diff === 0) return '预计今天结束';
  if (diff > 0) return `预计结束 ${diff} 天后`;
  return `预计 ${formatMonthDay(endDateISO)} 结束`;
}

function formatMonthDay(dateISO: string): string {
  const date = parseLocalDate(dateISO);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function startOfMonth(dateISO: string): string {
  const date = parseLocalDate(dateISO);
  return formatISODate(new Date(date.getFullYear(), date.getMonth(), 1));
}

function addMonths(dateISO: string, amount: number): string {
  const date = parseLocalDate(dateISO);
  return formatISODate(new Date(date.getFullYear(), date.getMonth() + amount, 1));
}

function diffInDays(fromDateISO: string, toDateISO: string): number {
  return Math.round((parseLocalDate(toDateISO).getTime() - parseLocalDate(fromDateISO).getTime()) / (24 * 60 * 60 * 1000));
}

function vibrate(pattern: VibratePattern) {
  if ('vibrate' in navigator) {
    navigator.vibrate(pattern);
  }
}
