import { useState, useMemo, useRef, useCallback, useEffect } from 'react';
import { isWellbeing } from '../utils/wellbeing';
import { createPortal } from 'react-dom';
import { haptic } from '../utils/helpers';
import {
  TIMEFRAMES, SMOOTH_WINDOWS,
  interpolateSmallGaps, smooth,
  formatXLabel, getXLabelInterval, buildPath, buildStepPath,
} from '../utils/chartHelpers';
import {
  getSymptomDailySeries,
  getSupplementDoseSeries,
  getHealthScoreSeries,
  getSleepDailySeries,
} from '../utils/correlationHelpers';
import { getProtocolEvents, normalRange, changeEffect, addDays } from '../utils/protocolEvents';
import { getInputEvents, nextDayEffect, majorEvents } from '../utils/inputEvents';
import HealthScoreCompact from './HealthScoreCompact';
import SeriesPicker from './SeriesPicker';
import SeriesAdd from './SeriesAdd';
import { useHealthScore } from '../hooks/useHealthScore';
import { computeHealthScore } from '../utils/healthScore';
import { useGarminSleep } from '../hooks/useGarminSleep';
import { METRICS as SLEEP_METRICS } from '../utils/sleepMetrics';
import { SLEEP_ENABLED } from '../utils/constants';
import { flarePeriods } from '../utils/flareCheck';
import { readStepsCache, refreshGarminSteps } from '../utils/garminSteps';
import './desktopNav.css';
import './insights.css';

// One hue family per series type; shades tell the (max 3) series of a type apart
const SYMPTOM_STYLES = [{ color: '#ff8a9e' }, { color: '#f472b6' }, { color: '#fecdd3' }];
const SUPPLEMENT_STYLES = [{ color: '#8b5cf6' }, { color: '#a78bfa' }, { color: '#c4b5fd' }];
const SLEEP_STYLES = [{ color: '#22d3ee' }, { color: '#06b6d4' }, { color: '#0ea5e9' }];

const HEALTH_SCORE_COLOR = '#86efac';
const FLARE_COLOR = '#f59e0b'; // the Home "Currently flaring" amber
// Phone overlays from Garmin: sleep score as a line, daily steps as soft bars along the bottom
const OVERLAY_SLEEP_COLOR = '#22d3ee';
const OVERLAY_STEPS_COLOR = '#c4b5fd';
const STEPS_BAND = 0.22; // steps bars use the bottom 22% of the plot, on their own scale
const dayDiff = (a, b) => Math.round((new Date(`${b}T12:00:00`) - new Date(`${a}T12:00:00`)) / 86400000);
const MARKER_COLOR = '#a78bfa'; // protocol changes share the supplements' hue: a marker, not a warning
const EVENT_COLOR = '#fbbf24'; // one-off days (alcohol, a food) read apart from protocol changes

export default function ComparisonStudio({
  entries,
  symptoms,
  stackItems,
  stackEntries,
  inputItems,
  inputEntries,
  trackingMode,
  isDesktop,
  setStackItems,
  user,
  barSlot,
  focusSymptomId,
  dailyNotes,
}) {
  const { days: sleepDays } = useGarminSleep(SLEEP_ENABLED ? user : null);
  const todayStr = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  const STORAGE_KEY = 'comparisonStudioSelections';

  const allSupplements = useMemo(
    () => (stackItems || []).sort((a, b) => a.name.localeCompare(b.name)),
    [stackItems]
  );
  const activeSymptoms = useMemo(
    () => (symptoms || []).filter(s => s.active).sort((a, b) => a.name.localeCompare(b.name)),
    [symptoms]
  );
  // What the chart can show: hidden symptoms too, since their history is still there (deleted ones never reach here)
  const chartSymptoms = useMemo(
    () => [...(symptoms || [])].sort((a, b) => a.name.localeCompare(b.name)),
    [symptoms]
  );

  const initialSelections = useMemo(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved) {
        // Migration: old format stored `supplement` as string, new format uses `supplements` array
        let supplements = [];
        if (Array.isArray(saved.supplements)) {
          supplements = saved.supplements.filter(id => id && (stackItems || []).some(i => i.id === id));
        } else if (saved.supplement && (stackItems || []).some(i => i.id === saved.supplement)) {
          supplements = [saved.supplement];
        }
        const validSymptoms = (saved.symptoms || []).filter(
          id => (symptoms || []).some(s => s.id === id)
        );
        const validSleep = SLEEP_ENABLED ? (saved.sleepMetrics || []).filter(k => SLEEP_METRICS.some(m => m.key === k)) : [];
        return {
          supplements,
          symptoms: validSymptoms,
          sleepMetrics: validSleep,
          primarySeriesId: saved.primarySeriesId || '',
          showHealthScore: saved.showHealthScore || false,
        };
      }
    } catch {}
    return { supplements: [], symptoms: [], sleepMetrics: [], primarySeriesId: '', showHealthScore: false };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Run once on mount only

  const [selectedSupplements, setSelectedSupplements] = useState(initialSelections.supplements);
  const [selectedSymptoms, setSelectedSymptoms] = useState(initialSelections.symptoms);
  const [selectedSleepMetrics, setSelectedSleepMetrics] = useState(initialSelections.sleepMetrics);
  const [primarySeriesId, setPrimarySeriesId] = useState(initialSelections.primarySeriesId || '');
  const [showSupplementPicker, setShowSupplementPicker] = useState(false);
  const [showSymptomPicker, setShowSymptomPicker] = useState(false);
  const [showSleepPicker, setShowSleepPicker] = useState(false);
  const [showHealthScore, setShowHealthScore] = useState(initialSelections.showHealthScore);
  const [timeframe, setTimeframe] = useState(30);
  const [startOffset, setStartOffset] = useState(0);
  const [touchX, setTouchX] = useState(null);
  // Flare periods from the day notes, shaded amber behind the lines. The Flares tile turns them on and off.
  const [showFlares, setShowFlares] = useState(() => {
    try { return localStorage.getItem('comparisonStudioFlares') !== 'off'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('comparisonStudioFlares', showFlares ? 'on' : 'off'); } catch { /* private mode */ }
  }, [showFlares]);
  // Phone: Sleep and Steps tiles turn their Garmin overlay on and off, the same way the Flares tile does
  const [showSleepOverlay, setShowSleepOverlay] = useState(() => {
    try { return localStorage.getItem('comparisonStudioSleep') === 'on'; } catch { return false; }
  });
  const [showStepsOverlay, setShowStepsOverlay] = useState(() => {
    try { return localStorage.getItem('comparisonStudioSteps') === 'on'; } catch { return false; }
  });
  useEffect(() => {
    try {
      localStorage.setItem('comparisonStudioSleep', showSleepOverlay ? 'on' : 'off');
      localStorage.setItem('comparisonStudioSteps', showStepsOverlay ? 'on' : 'off');
    } catch { /* private mode */ }
  }, [showSleepOverlay, showStepsOverlay]);
  // Steps draw at once from the stored copy, then refresh from the cloud now and each time the
  // app comes back to the front.
  const [stepsDays, setStepsDays] = useState(() => (isDesktop ? [] : readStepsCache()));
  useEffect(() => {
    if (isDesktop || !user) return undefined;
    let live = true;
    const load = () => refreshGarminSteps().then((rows) => { if (live && rows.length) setStepsDays(rows); });
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    load();
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; document.removeEventListener('visibilitychange', onVisible); };
  }, [isDesktop, user]);
  const svgRef = useRef(null);
  // Health score shows when user toggles it on, or when no other series are selected
  const hasAnySeries = selectedSupplements.length > 0 || selectedSymptoms.length > 0 || selectedSleepMetrics.length > 0;
  const healthScoreVisible = showHealthScore || !hasAnySeries;

  // Auto-focus search inputs when pickers open

  // Persist selections to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        supplements: selectedSupplements,
        symptoms: selectedSymptoms,
        sleepMetrics: selectedSleepMetrics,
        primarySeriesId,
        showHealthScore,
      }));
    } catch {}
  }, [selectedSupplements, selectedSymptoms, selectedSleepMetrics, primarySeriesId, showHealthScore]);

  // Auto-set primary to first available series when current primary is removed
  useEffect(() => {
    const allIds = [
      ...selectedSupplements, ...selectedSymptoms, ...selectedSleepMetrics,
      ...(showHealthScore ? ['__healthScore__'] : []),
    ].filter(Boolean);
    if (!allIds.includes(primarySeriesId) && allIds.length > 0) {
      setPrimarySeriesId(allIds[0]);
    }
  }, [selectedSupplements, selectedSymptoms, selectedSleepMetrics, primarySeriesId]);

  // Symptom selection
  const toggleSymptom = (symId) => {
    setSelectedSymptoms(prev => {
      if (prev.includes(symId)) return prev.filter(id => id !== symId);
      if (prev.length >= 3) return prev;
      return [...prev, symId];
    });
    haptic('light');
  };
  const removeSymptom = (symId) => {
    setSelectedSymptoms(prev => prev.filter(id => id !== symId));
    haptic('light');
  };

  const toggleSupplement = (suppId) => {
    setSelectedSupplements(prev => {
      if (prev.includes(suppId)) return prev.filter(id => id !== suppId);
      if (prev.length >= 3) return prev;
      return [...prev, suppId];
    });
    haptic('light');
  };
  const removeSupplement = (suppId) => {
    setSelectedSupplements(prev => prev.filter(id => id !== suppId));
    haptic('light');
  };

  const toggleSleep = (key) => {
    setSelectedSleepMetrics(prev => {
      if (prev.includes(key)) return prev.filter(k => k !== key);
      if (prev.length >= 3) return prev;
      return [...prev, key];
    });
    haptic('light');
  };
  const removeSleep = (key) => {
    setSelectedSleepMetrics(prev => prev.filter(k => k !== key));
    haptic('light');
  };

  const makePrimary = (id) => {
    setPrimarySeriesId(id);
    haptic('light');
  };

  // Opened from a symptom's History button: select that symptom and make it primary
  useEffect(() => {
    if (!focusSymptomId || !chartSymptoms.some(s => s.id === focusSymptomId)) return;
    setSelectedSymptoms(prev => {
      if (prev.includes(focusSymptomId)) return prev;
      return prev.length >= 3 ? [...prev.slice(0, 2), focusSymptomId] : [...prev, focusSymptomId];
    });
    setPrimarySeriesId(focusSymptomId);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusSymptomId]);

  // startOffset counts back from today to the window's END date, so changing the timeframe
  // keeps the right-hand date anchored and only moves the start.
  const dates = useMemo(() => {
    const result = [];
    const end = new Date();
    end.setDate(end.getDate() - startOffset);
    for (let i = timeframe - 1; i >= 0; i--) {
      const d = new Date(end);
      d.setDate(d.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      result.push(`${y}-${m}-${day}`);
    }
    return result;
  }, [timeframe, startOffset]);

  // Flares that touch the window, as index ranges into dates (clipped to the window), plus their full length
  const allFlares = useMemo(() => flarePeriods(dailyNotes), [dailyNotes]);
  const windowFlares = useMemo(() => {
    if (!dates.length) return [];
    const first = dates[0], last = dates[dates.length - 1];
    return allFlares
      .filter((f) => f.end >= first && f.start <= last)
      .map((f) => ({
        ...f,
        a: Math.max(0, dayDiff(first, f.start)),
        b: Math.min(dates.length - 1, dayDiff(first, f.end)),
        days: dayDiff(f.start, f.end) + 1,
      }));
  }, [allFlares, dates]);
  const flareDaysInWindow = windowFlares.reduce((n, f) => n + f.b - f.a + 1, 0);

  // Use the end date of the visible window so score updates when navigating
  const windowEndDate = dates.length > 0 ? dates[dates.length - 1] : todayStr;
  const healthScore = useHealthScore(windowEndDate, { symptoms, entries, trackingMode, rollingDays: timeframe });
  // Health score change in points against the window before this one. Needs 3 scored days there to mean anything.
  const healthScoreDelta = useMemo(() => {
    if (healthScore.rollingAvg === null) return null;
    const prior = [];
    for (let i = 1; i <= timeframe; i++) {
      const { score } = computeHealthScore(symptoms, entries, addDays(windowEndDate, -timeframe - i), trackingMode);
      if (score !== null) prior.push(score);
    }
    if (prior.length < 3) return null;
    return healthScore.rollingAvg - Math.round(prior.reduce((a, b) => a + b, 0) / prior.length);
  }, [healthScore.rollingAvg, symptoms, entries, windowEndDate, timeframe, trackingMode]);

  const suppItems = useMemo(
    () => selectedSupplements.map(id => stackItems.find(i => i.id === id)),
    [stackItems, selectedSupplements]
  );

  // SVG dimensions
  const H_MOBILE = 418;
  const MAX_MARKERS = isDesktop ? 8 : 5; // protocol-change lines drawn on the chart at once
  const chartContainerRef = useRef(null);
  const [desktopChartDims, setDesktopChartDims] = useState({ w: 500, h: 420 });
  useEffect(() => {
    if (!isDesktop) return;
    const el = chartContainerRef.current;
    if (!el) return;
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      if (width > 0 && height > 0) {
        setDesktopChartDims({ w: Math.round(width), h: Math.round(height) });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isDesktop]);
  const W = isDesktop ? desktopChartDims.w : 500;
  const H = isDesktop ? desktopChartDims.h : H_MOBILE;
  // Scale factor for fonts/strokes — designed for 500-unit base
  const s = W / 500;
  // Mobile drops the axis numbers (the scrub readout gives the values), so the plot runs nearly edge to edge
  const padLeft = (isDesktop ? 36 : 6) * s, padRight = (isDesktop ? 28 : 6) * s, padTop = (isDesktop ? 14 : 30) * s, padBottom = (isDesktop ? 22 : 36) * s;
  const chartW = W - padLeft - padRight;
  const chartH = H - padTop - padBottom;

  // ── Data pipeline ──

  const windowSize = SMOOTH_WINDOWS[timeframe] || 5;

  // Supplement: raw dose series with outlier capping (one per selected supplement)
  const suppDoseSeries = useMemo(() =>
    selectedSupplements.map(suppId => {
      const raw = getSupplementDoseSeries(stackEntries, stackItems, suppId, dates);
      const valid = raw.filter(v => v !== null && v > 0).sort((a, b) => a - b);
      let capped = raw;
      if (valid.length > 2) {
        const p95 = valid[Math.floor(valid.length * 0.95)];
        const cap = p95 * 3;
        capped = raw.map(v => (v !== null && v > cap) ? cap : v);
      }
      return capped.map(v => v === null ? 0 : v);
    }),
    [selectedSupplements, stackEntries, stackItems, dates]
  );

  // Transformed supplement data (stepped doses, no smoothing — one series per selected supplement)
  const suppTransformedSeries = useMemo(() =>
    suppDoseSeries.map(daily => ({
      values: [...daily], dates: [...dates], labels: [...dates],
    })),
    [suppDoseSeries, dates]
  );

  // Primary supplement index and derived data (used for Y-axis scaling)
  const primarySuppTransformed = useMemo(() => {
    const idx = selectedSupplements.indexOf(primarySeriesId);
    return idx >= 0 ? suppTransformedSeries[idx] : (suppTransformedSeries[0] || null);
  }, [selectedSupplements, primarySeriesId, suppTransformedSeries]);
  const primarySuppItem = useMemo(() => {
    const idx = selectedSupplements.indexOf(primarySeriesId);
    return idx >= 0 ? suppItems[idx] : (suppItems[0] || null);
  }, [selectedSupplements, primarySeriesId, suppItems]);

  // Y-axis range (from primary supplement only)
  const suppYMax = useMemo(() => {
    if (!primarySuppTransformed) return 100;
    const max = Math.max(...primarySuppTransformed.values.filter(v => v !== null && v !== undefined));
    if (!isFinite(max) || max <= 0) return primarySuppItem?.defaultDose || 100;
    const ceiling = Math.ceil(max * 1.1);
    return Math.max(ceiling, primarySuppItem?.defaultDose || 100);
  }, [primarySuppTransformed, primarySuppItem]);

  // Nice-number Y-axis labels
  const suppYLabels = useMemo(() => {
    const range = suppYMax;
    const roughStep = range / 5;
    const mag = Math.pow(10, Math.floor(Math.log10(roughStep || 1)));
    const residual = roughStep / mag;
    const niceStep = residual <= 1.5 ? mag : residual <= 3 ? 2 * mag : residual <= 7 ? 5 * mag : 10 * mag;
    const labels = [];
    for (let v = 0; v <= suppYMax; v += niceStep) labels.push(+v.toFixed(2)); // keep fractional steps (0.5, 1, 1.5…) distinct
    return labels;
  }, [suppYMax]);

  // Symptom data with transforms
  const symptomTransformed = useMemo(() =>
    selectedSymptoms.map(symId => {
      const daily = getSymptomDailySeries(entries, symId, dates, trackingMode);
      const filled = interpolateSmallGaps(daily);
      const smoothed = smooth(filled, windowSize);
      return { daily, raw: filled, smoothed, transformed: { values: smoothed, dates, labels: dates } };
    }),
    [selectedSymptoms, entries, dates, trackingMode, windowSize]
  );

  // Sleep series — daily values for each selected metric
  const sleepDailySeries = useMemo(() =>
    selectedSleepMetrics.map(key => getSleepDailySeries(sleepDays, key, dates)),
    [selectedSleepMetrics, sleepDays, dates]
  );

  const sleepTransformed = useMemo(() =>
    sleepDailySeries.map(daily => {
      const filled = interpolateSmallGaps(daily);
      const smoothed = smooth(filled, windowSize);
      return { daily, raw: filled, smoothed, transformed: { values: smoothed, dates, labels: dates } };
    }),
    [sleepDailySeries, dates, windowSize]
  );

  // Phone: health score and sleep are drawn as a rolling average that widens as you zoom out (raw at W,
  // 3 days at M, 7 at 3M, 21 at 6M), so 6 months shows the trend rather than day-to-day noise. The average reaches
  // past the window's edges for its days, so the ends don't flatten. Scrub readouts still show the day's own value.
  const trendWin = isDesktop ? 1 : ({ 7: 1, 30: 3, 90: 7, 180: 21 }[timeframe] || 1);
  const trendHalf = Math.floor(trendWin / 2);
  const trendDates = useMemo(() => (trendHalf === 0 ? dates : [
    ...Array.from({ length: trendHalf }, (_, i) => addDays(dates[0], i - trendHalf)),
    ...dates,
    ...Array.from({ length: trendHalf }, (_, i) => addDays(dates[dates.length - 1], i + 1)),
  ]), [dates, trendHalf]);
  const trendOf = useCallback((rawOverTrendDates) => {
    const filled = interpolateSmallGaps(rawOverTrendDates);
    if (trendHalf === 0) return filled;
    return smooth(filled, trendWin).slice(trendHalf, trendHalf + dates.length);
  }, [trendHalf, trendWin, dates.length]);

  const healthScoreTransformed = useMemo(() => {
    if (!healthScoreVisible) return null;
    const values = trendOf(getHealthScoreSeries(symptoms, entries, trendDates, trackingMode));
    return { values, dates: [...dates], labels: [...dates] };
  }, [healthScoreVisible, symptoms, entries, dates, trendDates, trendOf, trackingMode]);

  // Raw (unsmoothed) health score values for touch-inspect — actual day's score
  // Phone keeps a Health tile even while the line is off (dashed, like Sleep and Steps), so it needs the numbers either way
  const hsInspectValues = useMemo(() => {
    if (!healthScoreVisible && isDesktop) return null;
    return getHealthScoreSeries(symptoms, entries, dates, trackingMode);
  }, [healthScoreVisible, isDesktop, symptoms, entries, dates, trackingMode]);

  const hsInspectValue = useMemo(() => {
    if (touchX === null || !hsInspectValues) return null;
    const v = hsInspectValues[touchX];
    return v !== null && v !== undefined ? Math.round(v) : null;
  }, [touchX, hsInspectValues]);

  // Phone overlays: the night's sleep score (Garmin dates a night by the morning it ends) and the day's steps
  const overlaySleepRaw = useMemo(
    () => (isDesktop ? null : getSleepDailySeries(sleepDays, 'sleepScore', dates)),
    [isDesktop, sleepDays, dates]
  );
  const overlayStepsRaw = useMemo(() => {
    if (isDesktop) return null;
    const byDate = new Map(stepsDays.map((d) => [d.date, d.steps]));
    return dates.map((d) => (byDate.has(d) && byDate.get(d) > 0 ? byDate.get(d) : null));
  }, [isDesktop, stepsDays, dates]);
  const hasSleepData = !!overlaySleepRaw && sleepDays.length > 0;
  const hasStepsData = !!overlayStepsRaw && stepsDays.length > 0;
  const sleepOverlayOn = hasSleepData && showSleepOverlay;
  const stepsOverlayOn = hasStepsData && showStepsOverlay;
  // Steps bars show each day's own steps on every view, so a bar's height always matches the scrubbed number
  // (bars don't need the line's rolling average to read cleanly)
  const overlayStepsTrend = stepsOverlayOn ? overlayStepsRaw : null;

  // Dynamic Y-axis range for health score (rounded to nearest 10)
  const hsYRange = useMemo(() => {
    if (!healthScoreTransformed) return null;
    const valid = healthScoreTransformed.values.filter(v => v !== null);
    if (valid.length === 0) return { min: 0, max: 100 };
    const dataMin = Math.min(...valid);
    const dataMax = Math.max(...valid);
    const yMin = Math.floor(dataMin / 10) * 10;
    const yMax = Math.ceil(dataMax / 10) * 10;
    // Ensure at least 10% range so the chart isn't a flat line
    return { min: yMin, max: Math.max(yMax, yMin + 10) };
  }, [healthScoreTransformed]);

  // ── Level segments & insight data ──

  const primaryIsSymptom = selectedSymptoms.includes(primarySeriesId);
  const primaryIsSupplement = selectedSupplements.includes(primarySeriesId);
  const primaryIsSleep = selectedSleepMetrics.includes(primarySeriesId);
  // Sleep primary Y-axis range
  const primarySleepIdx = selectedSleepMetrics.indexOf(primarySeriesId);
  const primarySleepValues = primarySleepIdx >= 0 ? sleepTransformed[primarySleepIdx]?.transformed.values : null;
  const sleepYMax = useMemo(() => {
    if (!primaryIsSleep || !primarySleepValues) return 100;
    const valid = primarySleepValues.filter(v => v !== null && v !== undefined);
    if (valid.length === 0) return 100;
    const max = Math.max(...valid);
    return Math.ceil(max * 1.1) || 100;
  }, [primaryIsSleep, primarySleepValues]);
  const sleepYLabels = useMemo(() => {
    if (!primaryIsSleep) return [];
    const range = sleepYMax;
    const roughStep = range / 5;
    const mag = Math.pow(10, Math.floor(Math.log10(roughStep || 1)));
    const residual = roughStep / mag;
    const niceStep = residual <= 1.5 ? mag : residual <= 3 ? 2 * mag : residual <= 7 ? 5 * mag : 10 * mag;
    const labels = [];
    for (let v = 0; v <= sleepYMax; v += niceStep) labels.push(Math.round(v));
    return labels;
  }, [primaryIsSleep, sleepYMax]);

  // ── The primary symptom's own normal, change vs the previous window, and protocol changes ──

  // Usual range of the primary symptom over the last 90 days, whatever window is on screen
  const normalBand = useMemo(() => {
    if (!primaryIsSymptom) return null;
    const last90 = Array.from({ length: 90 }, (_, i) => addDays(todayStr, i - 89));
    return normalRange(getSymptomDailySeries(entries, primarySeriesId, last90, trackingMode));
  }, [primaryIsSymptom, primarySeriesId, entries, trackingMode, todayStr]);

  const primarySymptomColor = primaryIsSymptom ? SYMPTOM_STYLES[selectedSymptoms.indexOf(primarySeriesId)].color : null;
  const primaryDailyLogged = useMemo(
    () => (primaryIsSymptom ? getSymptomDailySeries(entries, primarySeriesId, dates, trackingMode) : null),
    [primaryIsSymptom, primarySeriesId, entries, dates, trackingMode]
  );

  // Each symptom's change in points against the window before this one (null until both have a few logged days)
  const symptomDeltas = useMemo(() => {
    const prior = Array.from({ length: timeframe }, (_, i) => addDays(dates[0], i - timeframe));
    const avgOf = (symId, ds) => {
      const logged = getSymptomDailySeries(entries, symId, ds, trackingMode).filter(v => v !== null && v !== undefined && v >= 0);
      return logged.length >= 3 ? logged.reduce((a, b) => a + b, 0) / logged.length : null;
    };
    const out = {};
    selectedSymptoms.forEach((symId) => {
      const now = avgOf(symId, dates);
      const before = avgOf(symId, prior);
      out[symId] = now !== null && before !== null ? now - before : null;
    });
    return out;
  }, [selectedSymptoms, entries, dates, timeframe, trackingMode]);

  // Starts, stops and dose changes, one marker per day; the chart shows the ones inside the window
  const allMarkers = useMemo(() => {
    const byDate = new Map();
    getProtocolEvents(stackItems, stackEntries, todayStr).forEach((ev) => {
      if (!byDate.has(ev.date)) byDate.set(ev.date, { date: ev.date, events: [] });
      byDate.get(ev.date).events.push(ev);
    });
    return [...byDate.values()].map(m => ({ ...m, label: m.events.length === 1 ? m.events[0].label : `${m.events.length} changes` }));
  }, [stackItems, stackEntries, todayStr]);
  // What every active symptom did after each change inside the window, judged only against stretches free of other
  // changes. Movers are the symptoms that clearly moved, biggest first; strength ranks one change against another.
  const windowMarkers = useMemo(() => {
    const strengthOf = (e) => Math.abs(e.delta) / Math.max(e.noise, 0.5);
    return allMarkers.map((m, i) => ({ m, i, idx: dates.indexOf(m.date) })).filter(x => x.idx >= 0).map(({ m, i, idx }) => {
      const bounds = { prevChange: allMarkers[i - 1]?.date || null, nextChange: allMarkers[i + 1]?.date || null };
      const effects = activeSymptoms.map(sym => ({
        sym,
        ...changeEffect((ds) => getSymptomDailySeries(entries, sym.id, ds, trackingMode), m.date, todayStr, bounds),
      }));
      const judged = effects.filter(e => e.status === 'ok');
      const movers = judged.filter(e => e.meaningful).sort((a, b) => strengthOf(b) - strengthOf(a));
      const status = judged.length > 0 ? 'ok' : effects.some(e => e.status === 'crowded') ? 'crowded' : 'early';
      return { ...m, idx, effect: { status, movers }, strength: movers.slice(0, 3).reduce((sum, e) => sum + strengthOf(e), 0) };
    });
  }, [allMarkers, dates, activeSymptoms, entries, trackingMode, todayStr]);

  // The chart draws at most MAX_MARKERS lines, strongest shift first. Under a month, changes with no clear shift
  // (or too recent to judge) fill any lines left over, newest first; from a month up, only clear shifts are drawn.
  const protocolMarkers = useMemo(() => {
    const ranked = [...windowMarkers].sort((a, b) => b.strength - a.strength || (a.date < b.date ? 1 : -1));
    const eligible = timeframe >= 30 ? ranked.filter(m => m.strength > 0) : ranked;
    return eligible.slice(0, MAX_MARKERS).sort((a, b) => a.idx - b.idx);
  }, [windowMarkers, timeframe, MAX_MARKERS]);

  // One-off days from the protocol's inputs (alcohol, a food) with how the next day went: every one in a short
  // window; from a month up, only the days whose next day clearly stood out
  const eventMarkers = useMemo(() => {
    const events = getInputEvents(inputItems, inputEntries);
    if (events.length === 0) return [];
    const eventDates = new Set(events.map(ev => ev.date));
    const datesByItem = new Map();
    events.forEach(ev => { if (!datesByItem.has(ev.itemId)) datesByItem.set(ev.itemId, []); datesByItem.get(ev.itemId).push(ev.date); });
    const scores = new Map();
    const scoreFor = (d) => {
      if (!scores.has(d)) scores.set(d, computeHealthScore(symptoms || [], entries, d, trackingMode).score);
      return scores.get(d);
    };
    const symptomFor = (symId, d) => getSymptomDailySeries(entries, symId, [d], trackingMode)[0];
    const byDate = new Map();
    events.forEach((ev) => {
      const idx = dates.indexOf(ev.date);
      if (idx < 0) return;
      if (!byDate.has(ev.date)) byDate.set(ev.date, { kind: 'event', key: `ev-${ev.date}`, date: ev.date, idx, events: [] });
      byDate.get(ev.date).events.push(ev);
    });
    const all = [...byDate.values()].map((m) => {
      const lead = m.events[0];
      const effect = nextDayEffect({
        date: m.date, todayStr, scoreFor, symptomFor, symptoms: activeSymptoms, eventDates,
        itemDates: datesByItem.get(lead.itemId).filter(d => d < m.date),
      });
      return { ...m, label: m.events.map(ev => ev.label).join(', '), effect };
    });
    return timeframe >= 30 ? majorEvents(all, MAX_MARKERS) : all;
  }, [inputItems, inputEntries, dates, symptoms, activeSymptoms, entries, trackingMode, todayStr, timeframe, MAX_MARKERS]);

  // Protocol changes and one-off days, in date order: the card under the chart steps through them
  const chartMarkers = useMemo(
    () => [...protocolMarkers.map(m => ({ ...m, kind: 'change', key: `pm-${m.date}` })), ...eventMarkers].sort((a, b) => a.idx - b.idx || (a.kind === 'change' ? -1 : 1)),
    [protocolMarkers, eventMarkers]
  );

  const [pickedMarkerKey, setPickedMarkerKey] = useState(null);
  const activeMarker = chartMarkers.find(m => m.key === pickedMarkerKey) || chartMarkers[chartMarkers.length - 1] || null;
  const markerEffect = activeMarker?.effect || null;

  // ── Chart points ──

  const suppPointSets = useMemo(() =>
    suppTransformedSeries.map((st, sIdx) => {
      const { values, dates: txDates } = st;
      const maxIdx = Math.max(1, txDates.length - 1);
      // For the primary supplement, use suppYMax directly
      // For secondary supplements, scale proportionally to primary's range
      const isPrimary = selectedSupplements[sIdx] === primarySeriesId;
      const ownMax = (() => {
        const max = Math.max(...values.filter(v => v !== null && v !== undefined));
        if (!isFinite(max) || max <= 0) return suppItems[sIdx]?.defaultDose || 100;
        return Math.ceil(max * 1.1);
      })();
      const scale = isPrimary ? 1 : (ownMax > 0 ? suppYMax / ownMax : 1);

      return values.map((val, i) => {
        const dateIdx = dates.indexOf(txDates[i]);
        const x = dateIdx >= 0
          ? padLeft + (dateIdx / Math.max(1, dates.length - 1)) * chartW
          : padLeft + (i / maxIdx) * chartW;
        const scaledVal = val !== null ? val * scale : null;
        return {
          x,
          y: scaledVal === null ? null : padTop + chartH - (scaledVal / suppYMax) * chartH,
          val, // Keep original value for tooltip
        };
      });
    }),
    [suppTransformedSeries, selectedSupplements, primarySeriesId, suppYMax, suppItems, dates, chartW, chartH, padLeft, padTop]
  );

  const symptomPointSets = useMemo(() =>
    symptomTransformed.map(sd => {
      const { values, dates: txDates } = sd.transformed;
      const maxIdx = Math.max(1, txDates.length - 1);
      return values.map((val, i) => {
        const dateIdx = dates.indexOf(txDates[i]);
        const x = dateIdx >= 0
          ? padLeft + (dateIdx / Math.max(1, dates.length - 1)) * chartW
          : padLeft + (i / maxIdx) * chartW;
        return {
          x,
          y: val === null ? null : padTop + chartH - (val / 5) * chartH,
          val,
        };
      });
    }),
    [symptomTransformed, dates, chartW, chartH]
  );

  const sleepPointSets = useMemo(() =>
    sleepTransformed.map((sd, sIdx) => {
      const { values, dates: txDates } = sd.transformed;
      const maxIdx = Math.max(1, txDates.length - 1);
      const isPrimary = selectedSleepMetrics[sIdx] === primarySeriesId;
      const ownMax = (() => {
        const valid = values.filter(v => v !== null && v !== undefined);
        if (valid.length === 0) return 1;
        const max = Math.max(...valid);
        return max > 0 ? Math.ceil(max * 1.1) : 1;
      })();
      const targetMax = primaryIsSleep ? sleepYMax : (primaryIsSupplement ? suppYMax : 5);
      const scale = isPrimary ? 1 : (ownMax > 0 ? targetMax / ownMax : 1);
      return values.map((val, i) => {
        const dateIdx = dates.indexOf(txDates[i]);
        const x = dateIdx >= 0
          ? padLeft + (dateIdx / Math.max(1, dates.length - 1)) * chartW
          : padLeft + (i / maxIdx) * chartW;
        const scaledVal = val !== null ? val * scale : null;
        return {
          x,
          y: scaledVal === null ? null : padTop + chartH - (scaledVal / targetMax) * chartH,
          val,
        };
      });
    }),
    [sleepTransformed, selectedSleepMetrics, primarySeriesId, primaryIsSleep, primaryIsSupplement, sleepYMax, suppYMax, dates, chartW, chartH, padLeft, padTop]
  );

  const healthScorePoints = useMemo(() => {
    if (!healthScoreTransformed || !hsYRange) return null;
    const { min: yMin, max: yMax } = hsYRange;
    const range = yMax - yMin;
    return healthScoreTransformed.values.map((val, i) => ({
      x: padLeft + (i / Math.max(1, dates.length - 1)) * chartW,
      y: val !== null ? padTop + chartH - ((val - yMin) / range) * chartH : null,
    }));
  }, [healthScoreTransformed, hsYRange, padLeft, chartW, chartH, padTop, dates.length]);

  // Sleep and steps overlays (phone): soft bars along the bottom, each the day's own value so a bar matches the
  // scrubbed number. Each fills its slot with the same small gap on every view; with both on, every slot splits in
  // two (sleep left, steps right), and either one alone takes the full width again. 3M and 6M group 3 and 6 days a bar (their
  // mean). Each is on its own scale: steps from zero (tallest = full band), sleep from a little under the window's
  // worst night so a bad night reads as a short bar.
  // Bars on 3M and 6M group 3 and 6 days (their mean), so they're about as wide as the month view's daily bars
  const barPer = timeframe >= 180 ? 6 : timeframe >= 90 ? 3 : 1;
  const overlayBars = useMemo(() => {
    const series = [];
    if (sleepOverlayOn) series.push({ key: 'sleep', vals: overlaySleepRaw, fill: 'url(#is-sleep-bar)', fromZero: false });
    if (overlayStepsTrend) series.push({ key: 'steps', vals: overlayStepsTrend, fill: OVERLAY_STEPS_COLOR, fromZero: true });
    if (!series.length) return null;
    const per = barPer;
    const step = chartW / Math.max(1, dates.length - 1);
    const gap = 2.5 * s, inner = 1 * s;
    const left = padLeft, right = padLeft + chartW;
    const out = [];
    series.forEach((se, k) => {
      const buckets = [];
      for (let a = 0; a < dates.length; a += per) {
        const vs = [];
        for (let i = a; i < Math.min(dates.length, a + per); i++) if (se.vals[i] !== null && se.vals[i] !== undefined) vs.push(se.vals[i]);
        if (!vs.length) continue;
        buckets.push({ a, b: Math.min(dates.length, a + per) - 1, v: vs.reduce((x, y) => x + y, 0) / vs.length });
      }
      if (!buckets.length) return;
      const hi = Math.max(...buckets.map(bk => bk.v));
      const lo = Math.min(...buckets.map(bk => bk.v));
      const floor = se.fromZero ? 0 : lo - Math.max(5, (hi - lo) * 0.35);
      if (hi - floor <= 0) return;
      buckets.forEach((bk) => {
        const cx = padLeft + ((bk.a + bk.b) / 2) * step;
        const full = Math.max(1.5 * s, per * step - gap);
        const w = series.length > 1 ? Math.max(0.75 * s, (full - inner) / 2) : full;
        const start = cx - full / 2 + (series.length > 1 ? k * (w + inner) : 0);
        const x0 = Math.max(left, start), x1 = Math.min(right, start + w);
        const h = ((bk.v - floor) / (hi - floor)) * chartH * STEPS_BAND;
        out.push({ key: `${se.key}-${bk.a}`, kind: se.key, fill: se.fill, i: bk.a, last: bk.b, x: x0, y: padTop + chartH - h, w: Math.max(0, x1 - x0), h });
      });
    });
    return out;
  }, [sleepOverlayOn, overlaySleepRaw, overlayStepsTrend, barPer, chartW, chartH, padLeft, padTop, dates.length, s]);

  // Phone 3M: same ~5 dates as the month view (every 10 days crowded the axis).
  const interval = (!isDesktop && timeframe > 30 && timeframe <= 90)
    ? Math.ceil(dates.length / 5)
    : getXLabelInterval(timeframe);
  const xLabels = useMemo(() => {
    const labels = [];
    // Phone 6M shows month names, so label each month's 1st (every 30 days gave "Aug, Aug").
    const monthStarts = !isDesktop && timeframe > 90;
    for (let i = 0; i < dates.length; i += monthStarts ? 1 : interval) {
      if (monthStarts && !dates[i].endsWith('-01')) continue;
      labels.push({
        x: padLeft + (i / Math.max(1, dates.length - 1)) * chartW,
        label: formatXLabel(dates[i], timeframe),
      });
    }
    return labels;
  }, [dates, interval, chartW, timeframe, padLeft, isDesktop]);

  const getSnappedIndex = useCallback((clientX) => {
    if (!svgRef.current) return null;
    const rect = svgRef.current.getBoundingClientRect();
    const xPx = (clientX - rect.left) / rect.width * W;
    const idx = Math.round((xPx - padLeft) / chartW * (dates.length - 1));
    return Math.max(0, Math.min(dates.length - 1, idx));
  }, [chartW, dates.length]);

  // Desktop: crosshair + tooltip on hover
  const [mouseY, setMouseY] = useState(null);
  const handleMouseMove = (e) => {
    setTouchX(getSnappedIndex(e.clientX));
    if (svgRef.current) {
      const rect = svgRef.current.getBoundingClientRect();
      setMouseY((e.clientY - rect.top) / rect.height * H);
    }
  };
  const handleMouseLeave = () => { setTouchX(null); setMouseY(null); };



  const crosshairData = useMemo(() => {
    if (touchX === null) return null;

    const dateLabel = formatXLabel(dates[touchX], timeframe);
    const symptomVals = symptomTransformed.map((sd, idx) => ({
      // Scrub shows the day's own value (AM/PM mean), not the smoothed line; an unrated day reads '--'
      val: sd.daily[touchX] ?? null,
      color: SYMPTOM_STYLES[idx].color,
      name: (() => { const s = symptoms.find(s => s.id === selectedSymptoms[idx]); return s ? s.name + (s.description ? ` (${s.description})` : '') : undefined; })(),
    }));

    const items = [];
    // Add all selected supplements
    selectedSupplements.forEach((suppId, idx) => {
      const item = suppItems[idx];
      const daily = suppDoseSeries[idx];
      const val = daily ? daily[touchX] : null;
      items.push({
        id: suppId,
        name: item?.name,
        color: SUPPLEMENT_STYLES[idx].color,
        val,
        unit: item?.unit || 'mg',
      });
    });
    // Add all selected symptoms
    selectedSymptoms.forEach((symId, idx) => {
      const sym = symptoms.find(s => s.id === symId);
      items.push({
        id: symId,
        name: sym ? sym.name + (sym.description ? ` (${sym.description})` : '') : undefined,
        color: SYMPTOM_STYLES[idx].color,
        val: symptomVals[idx]?.val ?? null,
        unit: '/5',
      });
    });
    // Add all selected sleep metrics
    selectedSleepMetrics.forEach((key, idx) => {
      const m = SLEEP_METRICS.find(mm => mm.key === key);
      const sd = sleepTransformed[idx];
      const val = sd?.daily[touchX];
      items.push({
        id: key,
        name: m?.label,
        color: SLEEP_STYLES[idx].color,
        val: val ?? null,
        unit: m?.unit || '',
      });
    });
    // A day with no score keeps its slot ('--'), so the readout doesn't reflow mid-scrub
    if (healthScoreVisible && hsInspectValues) {
      const hsVal = hsInspectValues[touchX];
      items.push({
        id: '__healthScore__',
        name: 'Health Score',
        color: HEALTH_SCORE_COLOR,
        val: hsVal !== null && hsVal !== undefined ? Math.round(hsVal) : null,
        unit: '%',
      });
    }
    const firstSuppPts = suppPointSets[0];
    const x = firstSuppPts ? firstSuppPts[touchX]?.x : padLeft + (touchX / Math.max(1, dates.length - 1)) * chartW;
    return { dateLabel, items, x };
  }, [touchX, dates, suppDoseSeries, suppPointSets, suppItems, selectedSupplements, symptomTransformed, symptoms, selectedSymptoms, selectedSleepMetrics, sleepTransformed, timeframe, chartW, healthScoreVisible, hsInspectValues, padLeft]);

  // Each series' average over the window; the legend shows these unless a day is being read off the chart
  const averageItems = useMemo(() => {
    const avg = (arr) => {
      const valid = arr.filter(v => v !== null);
      return valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
    };
    const items = [];
    // All selected supplements
    selectedSupplements.forEach((suppId, idx) => {
      const st = suppTransformedSeries[idx];
      const item = suppItems[idx];
      if (st) {
        const vals = st.values.filter(v => v !== null && v > 0);
        const suppAvg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
        items.push({ id: suppId, name: item?.name, color: SUPPLEMENT_STYLES[idx].color, val: suppAvg, unit: item?.unit || 'mg' });
      }
    });
    // All selected symptoms
    selectedSymptoms.forEach((symId, idx) => {
      const sd = symptomTransformed[idx];
      if (sd) {
        const sym = symptoms.find(s => s.id === symId);
        items.push({
          id: symId,
          name: sym ? sym.name + (sym.description ? ` (${sym.description})` : '') : undefined,
          color: SYMPTOM_STYLES[idx].color,
          val: avg(sd.smoothed),
          unit: '/5',
        });
      }
    });
    // All selected sleep metrics
    selectedSleepMetrics.forEach((key, idx) => {
      const m = SLEEP_METRICS.find(mm => mm.key === key);
      const sd = sleepTransformed[idx];
      if (sd) {
        items.push({
          id: key,
          name: m?.label,
          color: SLEEP_STYLES[idx].color,
          val: avg(sd.smoothed),
          unit: m?.unit || '',
        });
      }
    });
    if (healthScoreVisible && healthScoreTransformed) {
      // The window's own logged days (the drawn line is a rolling average that reaches past the window's edges)
      const vals = interpolateSmallGaps(hsInspectValues || []).filter(v => v !== null && v !== undefined);
      const hsAvg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
      items.push({
        id: '__healthScore__',
        name: 'Health Score',
        color: HEALTH_SCORE_COLOR,
        val: hsAvg !== null ? Math.round(hsAvg) : null,
        unit: '%',
      });
    }
    return { dateLabel: 'Average', items, x: null };
  }, [suppTransformedSeries, suppItems, selectedSupplements, symptomTransformed, symptoms, selectedSymptoms, selectedSleepMetrics, sleepTransformed, healthScoreVisible, healthScoreTransformed, hsInspectValues]);
  const legendItems = crosshairData || averageItems;

  // Max offset: based on earliest data point across selected symptoms/supplement/health score
  const maxOffset = useMemo(() => {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    let earliest = null;

    for (const symId of selectedSymptoms) {
      for (const key of Object.keys(entries || {})) {
        if (key.includes(`-${symId}-`)) {
          const e = entries[key];
          if (e?.date && (!earliest || e.date < earliest)) earliest = e.date;
        }
      }
    }

    for (const suppId of selectedSupplements) {
      for (const key of Object.keys(stackEntries || {})) {
        if (key.endsWith(`-${suppId}`)) {
          const e = stackEntries[key];
          if (e?.taken) {
            const dateStr = key.slice(0, 10);
            if (!earliest || dateStr < earliest) earliest = dateStr;
          }
        }
      }
    }

    if (sleepDays.length > 0 && selectedSleepMetrics.length > 0) {
      for (const d of sleepDays) {
        if (d.date && (!earliest || d.date < earliest)) earliest = d.date;
      }
    }

    // When health score is visible, use all entry dates for navigation range
    if (healthScoreVisible) {
      for (const key of Object.keys(entries || {})) {
        const e = entries[key];
        if (e?.date && (!earliest || e.date < earliest)) earliest = e.date;
      }
    }

    if (!earliest) return 0;
    const earliestDate = new Date(earliest + 'T12:00:00');
    const totalDays = Math.round((today - earliestDate) / (1000 * 60 * 60 * 24));
    return Math.max(0, totalDays - timeframe);
  }, [selectedSymptoms, selectedSupplements, selectedSleepMetrics, sleepDays, healthScoreVisible, entries, stackEntries, timeframe]);

  // Clamp startOffset when maxOffset shrinks
  useEffect(() => { setStartOffset(prev => Math.min(prev, maxOffset)); }, [maxOffset]);

  // Date window label
  const dateWindowLabel = useMemo(() => {
    if (dates.length === 0) return '';
    const fmt = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return `${fmt(dates[0])} — ${fmt(dates[dates.length - 1])}`;
  }, [dates]);

  const showDots = timeframe <= 7;

  // ── Series pickers ──
  // Phone: one "Add to chart" page for every type (SeriesAdd); desktop keeps a picker per type
  const [showAdd, setShowAdd] = useState(false);
  const addPanel = !isDesktop && showAdd && (
    <SeriesAdd
      supplements={allSupplements}
      symptoms={chartSymptoms}
      entries={entries}
      stackEntries={stackEntries}
      trackingMode={trackingMode}
      todayStr={todayStr}
      selectedSupplements={selectedSupplements}
      selectedSymptoms={selectedSymptoms}
      suppColors={SUPPLEMENT_STYLES.map(st => st.color)}
      symColors={SYMPTOM_STYLES.map(st => st.color)}
      onToggleSupplement={toggleSupplement}
      onToggleSymptom={toggleSymptom}
      onClearAll={() => { setSelectedSupplements([]); setSelectedSymptoms([]); haptic('light'); }}
      onClose={() => setShowAdd(false)}
    />
  );
  const supplementPickerPanel = showSupplementPicker && (
    <SeriesPicker
      title="Supplements" noun="supplements" isDesktop={isDesktop}
      items={allSupplements}
      selectedIds={selectedSupplements}
      colors={SUPPLEMENT_STYLES.map(st => st.color)}
      onToggle={toggleSupplement}
      onClose={() => setShowSupplementPicker(false)}
    />
  );
  const symptomPickerPanel = showSymptomPicker && (
    <SeriesPicker
      title="Symptoms & wellbeing" noun="items" isDesktop={isDesktop}
      items={chartSymptoms}
      selectedIds={selectedSymptoms}
      colors={SYMPTOM_STYLES.map(st => st.color)}
      onToggle={toggleSymptom}
      onClose={() => setShowSymptomPicker(false)}
    />
  );
  const sleepPickerPanel = showSleepPicker && (
    <SeriesPicker
      title="Sleep metrics" noun="sleep metrics" isDesktop={isDesktop}
      items={SLEEP_METRICS.map(m => ({ id: m.key, name: m.label }))}
      selectedIds={selectedSleepMetrics}
      colors={SLEEP_STYLES.map(st => st.color)}
      onToggle={toggleSleep}
      onClose={() => setShowSleepPicker(false)}
      emptyState={sleepDays.length === 0 && (
        <div className="is-pick-empty">No Garmin sleep data connected.<br />Connect Garmin in Settings to see sleep metrics here.</div>
      )}
    />
  );

  // Day under the crosshair, e.g. "Fri, Sep 11"
  const scrubDate = touchX !== null && dates[touchX]
    ? new Date(dates[touchX] + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
    : null;

  // ── SVG chart content (shared between desktop/mobile) ──
  // Primary series is a solid, full-strength line; everything else is dashed and recedes (dose steps most of all)
  const axisNum = (v) => (v >= 1000 ? `${+(v / 1000).toFixed(1)}k` : v); // keeps 4-digit doses inside the gutter
  const lineProps = (isPrimary, isStep = false) => isPrimary
    ? { strokeWidth: (isDesktop ? 1.3 : 2.5) * s, opacity: 1 }
    : {
        strokeWidth: (isDesktop ? (isStep ? 0.7 : 0.9) : (isStep ? 1.4 : 1.8)) * s,
        strokeDasharray: isStep ? `${3 * s},${3 * s}` : `${6 * s},${4 * s}`,
        opacity: isStep ? 0.4 : 0.55,
      };
  const chartSVGContent = (
    <>
      {/* Flare periods: a soft amber band from the first flare day to the last, behind everything */}
      {showFlares && windowFlares.map((f) => {
        const step = chartW / Math.max(1, dates.length - 1);
        let x0 = Math.max(padLeft, padLeft + f.a * step - step / 2);
        const x1 = Math.min(W - padRight, padLeft + f.b * step + step / 2);
        if (x1 - x0 < step) x0 = Math.max(padLeft, x1 - step); // a one-day flare at the edge still reads
        return <rect key={`flare-${f.start}`} x={x0} y={padTop} width={Math.max(0, x1 - x0)} height={chartH} fill={FLARE_COLOR} opacity={0.1} />;
      })}
      {/* Grid lines — follow primary series scale */}
      {healthScoreVisible && (!hasAnySeries || primarySeriesId === '__healthScore__') && hsYRange ? (
        (() => {
          const { min: yMin, max: yMax } = hsYRange;
          const step = (yMax - yMin) <= 30 ? 5 : 10;
          const labels = [];
          for (let v = yMin; v <= yMax; v += step) labels.push(v);
          return labels.map(val => {
            const y = padTop + chartH - ((val - yMin) / (yMax - yMin)) * chartH;
            return <line key={val} x1={padLeft} y1={y} x2={W - padRight} y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth={(isDesktop ? 0.5 : 0.8) * s} />;
          });
        })()
      ) : primaryIsSleep && selectedSleepMetrics.length > 0 ? (
        sleepYLabels.map(val => {
          const y = padTop + chartH - (val / sleepYMax) * chartH;
          return <line key={val} x1={padLeft} y1={y} x2={W - padRight} y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth={(isDesktop ? 0.5 : 0.8) * s} />;
        })
      ) : primaryIsSupplement && selectedSupplements.length > 0 ? (
        suppYLabels.map(val => {
          const y = padTop + chartH - (val / suppYMax) * chartH;
          return <line key={val} x1={padLeft} y1={y} x2={W - padRight} y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth={(isDesktop ? 0.5 : 0.8) * s} />;
        })
      ) : (
        [0, 1, 2, 3, 4, 5].map(sev => {
          const y = padTop + chartH - (sev / 5) * chartH;
          return <line key={sev} x1={padLeft} y1={y} x2={W - padRight} y2={y} stroke="rgba(255,255,255,0.07)" strokeWidth={(isDesktop ? 0.5 : 0.8) * s} />;
        })
      )}

      {/* Sleep score overlay (phone): a cyan area fading downward with a thin solid edge, so it reads apart from
          the symptom lines; it spans its own range, separate from the health line */}
      {/* Sleep + steps overlays (phone): soft bars along the bottom, the scrubbed day a little brighter */}
      {overlayBars && (
        <g>
          <defs>
            <linearGradient id="is-sleep-bar" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={OVERLAY_SLEEP_COLOR} stopOpacity="0.55" />
              <stop offset="1" stopColor={OVERLAY_SLEEP_COLOR} stopOpacity="0.12" />
            </linearGradient>
          </defs>
          {overlayBars.map((b) => {
            const lit = touchX !== null && touchX >= b.i && touchX <= b.last;
            return (
              <rect key={b.key} x={b.x} y={b.y} width={b.w} height={b.h} rx={Math.min(2.5 * s, b.w / 2)} fill={b.fill}
                opacity={b.kind === 'sleep' ? (lit ? 1 : 0.7) : (lit ? 0.55 : 0.28)} />
            );
          })}
        </g>
      )}

      {/* Axis lines — left and bottom edges (desktop only) */}
      {isDesktop && <>
        <line x1={padLeft} y1={padTop} x2={padLeft} y2={padTop + chartH} stroke="rgba(255,255,255,0.12)" strokeWidth={0.5 * s} />
        <line x1={padLeft} y1={padTop + chartH} x2={W - padRight} y2={padTop + chartH} stroke="rgba(255,255,255,0.12)" strokeWidth={0.5 * s} />
      </>}

      {/* Left Y-axis — primary series scale (desktop; mobile keeps just the lines) */}
      {!isDesktop ? null : healthScoreVisible && (!hasAnySeries || primarySeriesId === '__healthScore__') && hsYRange ? (
        (() => {
          const { min: yMin, max: yMax } = hsYRange;
          const step = (yMax - yMin) <= 30 ? 5 : 10;
          const labels = [];
          for (let v = yMin; v <= yMax; v += step) labels.push(v);
          return labels.map(val => {
            const y = padTop + chartH - ((val - yMin) / (yMax - yMin)) * chartH;
            return (
              <text key={`l-${val}`} x={padLeft - 6 * s} y={y + 3.5 * s} textAnchor="end"
                fill={isDesktop ? '#6b7280' : '#9ca3af'} fontSize={(isDesktop ? 7 : 11) * s} fontFamily="inherit" fontWeight={isDesktop ? 'normal' : '500'}>{val}%</text>
            );
          });
        })()
      ) : primaryIsSleep && selectedSleepMetrics.length > 0 ? (
        sleepYLabels.map(val => {
          const y = padTop + chartH - (val / sleepYMax) * chartH;
          return (
            <text key={`l-${val}`} x={padLeft - 6 * s} y={y + 3.5 * s} textAnchor="end"
              fill={isDesktop ? '#6b7280' : '#9ca3af'} fontSize={(isDesktop ? 7 : 11) * s} fontFamily="inherit" fontWeight={isDesktop ? 'normal' : '500'}>{axisNum(val)}</text>
          );
        })
      ) : primaryIsSupplement && selectedSupplements.length > 0 ? (
        suppYLabels.map(val => {
          const y = padTop + chartH - (val / suppYMax) * chartH;
          return (
            <text key={`l-${val}`} x={padLeft - 6 * s} y={y + 3.5 * s} textAnchor="end"
              fill={isDesktop ? '#6b7280' : '#9ca3af'} fontSize={(isDesktop ? 7 : 11) * s} fontFamily="inherit" fontWeight={isDesktop ? 'normal' : '500'}>{axisNum(val)}</text>
          );
        })
      ) : (
        [0, 1, 2, 3, 4, 5].map(sev => {
          const y = padTop + chartH - (sev / 5) * chartH;
          return (
            <text key={`l-${sev}`} x={padLeft - 6 * s} y={y + 3.5 * s} textAnchor="end"
              fill={isDesktop ? '#6b7280' : '#9ca3af'} fontSize={(isDesktop ? 7 : 11) * s} fontFamily="inherit" fontWeight={isDesktop ? 'normal' : '500'}>{sev}</text>
          );
        })
      )}

      {/* Right Y-axis: secondary scale (only when dual-axis mode) */}
      {isDesktop && selectedSupplements.length > 0 && selectedSymptoms.length > 0 && (
        primaryIsSupplement ? (
          [0, 2.5, 5].map((sev, i) => {
            const y = padTop + chartH - (sev / 5) * chartH;
            return (
              <text key={`r-${i}`} x={W - padRight + 6 * s} y={y + 3.5 * s} textAnchor="start"
                fill="#6b7280" fontSize={(isDesktop ? 7 : 11) * s} fontFamily="inherit" fontWeight={isDesktop ? 'normal' : '500'}>{sev}</text>
            );
          })
        ) : (
          suppYLabels.map((val, i) => {
            const y = padTop + chartH - (val / suppYMax) * chartH;
            return (
              <text key={`r-${i}`} x={W - padRight + 6 * s} y={y + 3.5 * s} textAnchor="start"
                fill="#6b7280" fontSize={(isDesktop ? 7 : 11) * s} fontFamily="inherit" fontWeight={isDesktop ? 'normal' : '500'}>{axisNum(val)}</text>
            );
          })
        )
      )}

      {/* X-axis */}
      {xLabels.map((lbl, i) => (
        <text key={i} x={lbl.x} y={H - (isDesktop ? 6 : 10) * s}
          textAnchor={isDesktop ? 'middle' : i === 0 ? 'start' : lbl.x > W - padRight - 20 * s ? 'end' : 'middle'}
          fill={isDesktop ? '#6b7280' : '#9ca3af'} fontSize={(isDesktop ? 7 : 16) * s} fontFamily="inherit" fontWeight={isDesktop ? 'normal' : '500'}>{lbl.label}</text>
      ))}

      {/* The primary symptom's usual range, and what was actually logged each day */}
      {normalBand && (() => {
        const yHi = padTop + chartH - (normalBand.hi / 5) * chartH;
        const yLo = padTop + chartH - (normalBand.lo / 5) * chartH;
        return (
          <g>
            <rect x={padLeft} y={yHi} width={chartW} height={Math.max(0, yLo - yHi)} fill={primarySymptomColor} opacity={0.1} />
            <text x={W - padRight - 4 * s} y={yHi + (isDesktop ? 9 : 19) * s} textAnchor="end" fill="#9ca3af" opacity={0.8}
              fontSize={(isDesktop ? 7 : 15) * s} fontFamily="inherit">your normal</text>
          </g>
        );
      })()}
      {!showDots && primaryDailyLogged && timeframe <= 90 && primaryDailyLogged.map((val, i) => (
        val !== null && val !== undefined && val >= 0 && (
          <circle key={`raw-${i}`} cx={padLeft + (i / Math.max(1, dates.length - 1)) * chartW} cy={padTop + chartH - (val / 5) * chartH}
            r={(isDesktop ? 1.5 : 2.2) * s} fill={primarySymptomColor} opacity={0.45} />
        )
      ))}

      {/* Supplement lines */}
      {suppPointSets.map((pts, idx) => (
        <g key={`supp-${idx}`}>
          <path d={buildStepPath(pts, 4 * s)} fill="none"
            stroke={SUPPLEMENT_STYLES[idx].color}
            strokeLinecap="round" strokeLinejoin="round" {...lineProps(selectedSupplements[idx] === primarySeriesId, true)} />
          {showDots && selectedSupplements[idx] === primarySeriesId && pts.map((pt, i) => (
            pt.y !== null && <circle key={`sd-${idx}-${i}`} cx={pt.x} cy={pt.y} r={1.8 * s}
              fill="rgb(15,17,21)" stroke={SUPPLEMENT_STYLES[idx].color} strokeWidth={0.8 * s} />
          ))}
        </g>
      ))}

      {/* Symptom lines */}
      {symptomPointSets.map((pts, idx) => (
        <g key={`sym-${idx}`}>
          <path d={buildPath(pts)} fill="none" stroke={SYMPTOM_STYLES[idx].color} strokeLinecap="round" strokeLinejoin="round" {...lineProps(selectedSymptoms[idx] === primarySeriesId)} />
          {showDots && selectedSymptoms[idx] === primarySeriesId && pts.map((pt, i) => (
            pt.y !== null && <circle key={`syd-${idx}-${i}`} cx={pt.x} cy={pt.y} r={1.2 * s} fill="rgb(15,17,21)" stroke={SYMPTOM_STYLES[idx].color} strokeWidth={0.7 * s} />
          ))}
        </g>
      ))}

      {/* Sleep lines */}
      {sleepPointSets.map((pts, idx) => (
        <g key={`sleep-${idx}`}>
          <path d={buildPath(pts)} fill="none" stroke={SLEEP_STYLES[idx].color} strokeLinecap="round" strokeLinejoin="round" {...lineProps(selectedSleepMetrics[idx] === primarySeriesId)} />
          {showDots && selectedSleepMetrics[idx] === primarySeriesId && pts.map((pt, i) => (
            pt.y !== null && <circle key={`sld-${idx}-${i}`} cx={pt.x} cy={pt.y} r={1.2 * s} fill="rgb(15,17,21)" stroke={SLEEP_STYLES[idx].color} strokeWidth={0.7 * s} />
          ))}
        </g>
      ))}


      {/* Health Score line */}
      {healthScorePoints && (
        <path
          d={buildPath(healthScorePoints)}
          fill="none"
          stroke={HEALTH_SCORE_COLOR}
          strokeLinecap="round"
          strokeLinejoin="round"
          {...lineProps(!isDesktop || primarySeriesId === '__healthScore__' || !hasAnySeries)}
        />
      )}

      {/* Protocol changes: a flag on the time axis; the picked one carries its label. Desktop only: on a phone they got in the way. */}
      {isDesktop && chartMarkers.map((m) => {
        const x = padLeft + (m.idx / Math.max(1, dates.length - 1)) * chartW;
        const active = activeMarker?.key === m.key;
        const color = m.kind === 'event' ? EVENT_COLOR : MARKER_COLOR;
        const base = padTop + chartH;
        const flag = (isDesktop ? 3 : 5) * s;
        const nearRight = x > W - padRight - (isDesktop ? 90 : 190) * s;
        return (
          <g key={m.key} opacity={active ? 1 : 0.45} style={{ cursor: 'pointer' }} onClick={() => { setPickedMarkerKey(m.key); haptic('light'); }}>
            <title>{m.events.map(ev => ev.label).join(', ')}</title>
            <rect x={x - 8 * s} y={padTop} width={16 * s} height={chartH} fill="transparent" />
            <line x1={x} y1={padTop} x2={x} y2={base} stroke={color} strokeWidth={(isDesktop ? 0.6 : 1.2) * s} strokeDasharray={m.kind === 'event' ? `${1 * s},${2.5 * s}` : `${3 * s},${3 * s}`} />
            {m.kind === 'event'
              ? <circle cx={x} cy={base - flag * 0.7} r={flag * 0.75} fill={color} />
              : <path d={`M${x - flag} ${base} L${x} ${base - flag * 1.4} L${x + flag} ${base} Z`} fill={color} />}
            {active && !(touchX !== null && !isDesktop) && (
              <text x={nearRight ? x - 4 * s : x + 4 * s} y={padTop - (isDesktop ? 4 : 9) * s} textAnchor={nearRight ? 'end' : 'start'}
                fill={color} fontSize={(isDesktop ? 7 : 16) * s} fontFamily="inherit" fontWeight="500">{m.label}</text>
            )}
          </g>
        );
      })}

      {/* Crosshair + tooltip */}
      {crosshairData && (
        <>
          <line x1={crosshairData.x} y1={padTop} x2={crosshairData.x} y2={padTop + chartH} stroke="rgba(255,255,255,0.3)" strokeWidth={(isDesktop ? 0.5 : 1) * s} />
          {isDesktop && mouseY !== null && (() => {
            const tooltipW = 140 * s;
            const tooltipH = (28 + crosshairData.items.length * 20) * s;
            const flipX = crosshairData.x + tooltipW + 15 * s > W - padRight;
            const tx = flipX ? crosshairData.x - tooltipW - 10 * s : crosshairData.x + 10 * s;
            const ty = Math.max(padTop, Math.min(mouseY - tooltipH / 2, padTop + chartH - tooltipH));
            return (
              <foreignObject x={tx} y={ty} width={tooltipW} height={tooltipH}>
                <div xmlns="http://www.w3.org/1999/xhtml" style={{
                  background: '#17191c',
                  border: '1px solid rgba(255,255,255,0.12)',
                  borderRadius: `${6 * s}px`,
                  padding: `${6 * s}px ${8 * s}px`,
                  fontFamily: 'inherit',
                  pointerEvents: 'none',
                }}>
                  <div style={{ color: '#9ca3af', fontSize: `${7 * s}px`, marginBottom: `${4 * s}px`, fontWeight: '500' }}>
                    {scrubDate}
                  </div>
                  {crosshairData.items.map((item, i) => (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', gap: `${4 * s}px`, marginTop: `${2 * s}px` }}>
                      <span style={{ width: `${5 * s}px`, height: `${5 * s}px`, borderRadius: '50%', background: item.color, flexShrink: 0 }} />
                      <span style={{ color: '#d1d5db', fontSize: `${7 * s}px`, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.name}
                      </span>
                      <span style={{ color: '#f3f4f6', fontSize: `${7.5 * s}px`, fontWeight: '600', fontVariantNumeric: 'tabular-nums' }}>
                        {item.val !== null && item.val !== undefined && isFinite(item.val)
                          ? (item.unit === '/5' ? item.val.toFixed(1) : (Number.isInteger(item.val) ? item.val : item.val.toFixed(1)))
                          : '—'}
                      </span>
                      <span style={{ color: '#6b7280', fontSize: `${6 * s}px` }}>{item.unit}</span>
                    </div>
                  ))}
                </div>
              </foreignObject>
            );
          })()}
        </>
      )}
    </>
  );

  // ── Series rows with inline stats (shared between desktop/mobile) ──
  const fmtVal = (val, fixed) => (val === null || val === undefined || !isFinite(val))
    ? '--'
    : (fixed ? val.toFixed(1) : (Math.abs(val) >= 10 ? Math.round(val) : +val.toFixed(1))); // 1516 mg, not 1515.8
  // Symptoms: down is good; wellbeing (`up`): up is good. Under a tenth of a point is "no change".
  const deltaTag = (delta, title, up = false) => {
    if (delta === null || delta === undefined) return null;
    const flat = Math.abs(delta) < 0.1;
    return (
      <span className={`delta ${flat ? '' : (delta < 0) !== up ? 'good' : 'bad'}`} title={title}>
        {flat ? '–' : `${delta < 0 ? '▼' : '▲'}${Math.abs(delta).toFixed(1)}`}
      </span>
    );
  };
  const seriesRow = ({ id, color, name, val, unit, delta, up, onRemove }) => (
    <div key={id} className={`${isDesktop ? 'is-row' : 'is-pill'}${id === primarySeriesId ? ' on' : ''}`} onClick={() => makePrimary(id)}>
      <span className="dot" style={{ background: color }} />
      <span className="name">{name}</span>
      {isDesktop && <span className="val">{val}{unit && val !== '--' && <small> {unit}</small>}</span>}
      {isDesktop && !crosshairData && deltaTag(delta, `vs previous ${timeframe} days`, up)}
      <button className="x" aria-label={`Remove ${name}`} onClick={(e) => { e.stopPropagation(); onRemove(); }}>&times;</button>
    </div>
  );
  const legendVal = (id) => legendItems.items.find(it => it.id === id)?.val ?? null;
  const addSupplement = selectedSupplements.length < 3 && (
    <button className="dn-btn is-add" onClick={() => { setShowSupplementPicker(true); haptic('light'); }}>+ Supplement</button>
  );
  const addSymptom = selectedSymptoms.length < 3 && (
    <button className="dn-btn is-add" onClick={() => { setShowSymptomPicker(true); haptic('light'); }}>+ Symptom</button>
  );
  const addSleep = SLEEP_ENABLED && selectedSleepMetrics.length < 3 && (
    <button className="dn-btn is-add" onClick={() => { setShowSleepPicker(true); haptic('light'); }}>+ Sleep</button>
  );
  // Desktop: full-width rows with each add button under its own group. Mobile: one wrapping row of pills under the chart, add pills last.
  const seriesChips = (
    <div className={isDesktop ? 'is-rows' : 'is-pills'}>
      {selectedSupplements.map((suppId, idx) => seriesRow({
        id: suppId,
        color: SUPPLEMENT_STYLES[idx].color,
        name: allSupplements.find(s => s.id === suppId)?.name,
        val: fmtVal(legendVal(suppId)),
        unit: suppItems[idx]?.unit || 'mg',
        onRemove: () => removeSupplement(suppId),
      }))}
      {isDesktop && addSupplement}

      {selectedSymptoms.map((symId, idx) => {
        const sym = chartSymptoms.find(s => s.id === symId);
        return seriesRow({
          id: symId,
          color: SYMPTOM_STYLES[idx].color,
          name: `${sym?.name ?? ''}${sym?.description ? ` (${sym.description})` : ''}`,
          val: fmtVal(legendVal(symId), true),
          delta: symptomDeltas[symId],
          up: isWellbeing(sym),
          onRemove: () => removeSymptom(symId),
        });
      })}
      {isDesktop && addSymptom}

      {SLEEP_ENABLED && (
        <>
          {selectedSleepMetrics.map((metricKey, idx) => {
            const metric = SLEEP_METRICS.find(m => m.key === metricKey);
            return seriesRow({
              id: metricKey,
              color: SLEEP_STYLES[idx].color,
              name: metric?.label,
              val: fmtVal(legendVal(metricKey)),
              unit: metric?.unit || '',
              onRemove: () => removeSleep(metricKey),
            });
          })}
          {isDesktop && addSleep}
        </>
      )}
    </div>
  );

  // ── Range controls: timeframe + date window (context bar on desktop, above the chart on mobile) ──
  // Desktop steps half a window; mobile a whole one (M steps a month)
  const step = isDesktop ? Math.round(timeframe / 2) : timeframe;
  const stepBack = () => { setStartOffset(prev => Math.min(prev + step, maxOffset)); haptic('light'); };
  const stepForward = () => { setStartOffset(prev => Math.max(prev - step, 0)); haptic('light'); };
  const rangeControls = (
    <>
      <div className="dn-step">
        <button onClick={stepBack} disabled={startOffset >= maxOffset} aria-label="Earlier"><svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6" /></svg></button>
        <span className="dn-date">{dateWindowLabel}</span>
        <button onClick={stepForward} disabled={startOffset === 0} aria-label="Later"><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6" /></svg></button>
      </div>
      <div className="dn-seg">
        {TIMEFRAMES.map(tf => (
          <button key={tf.days} className={timeframe === tf.days ? 'on' : ''} onClick={() => { setTimeframe(tf.days); haptic('light'); }}>{tf.label}</button>
        ))}
      </div>
    </>
  );

  const valuesCaption = (
    <div className={`is-cap${scrubDate ? ' on' : ''}`}>{scrubDate || `${timeframe}-day average${selectedSymptoms.length > 0 ? ` · change vs previous ${timeframe}` : ''}`}</div>
  );

  // One line under the chart. For a protocol change: which symptoms clearly moved since. For a one-off day (alcohol,
  // a food): how the next day went against the usual. With several in the window, tapping it steps to the next one.
  const sinceText = activeMarker && (activeMarker.events.length === 1 ? activeMarker.events[0].since : `${activeMarker.events.length} protocol changes`);
  const nextMarker = () => {
    const i = chartMarkers.findIndex(m => m.key === activeMarker.key);
    setPickedMarkerKey(chartMarkers[(i + 1) % chartMarkers.length].key);
    haptic('light');
  };
  const markerIndex = activeMarker ? chartMarkers.findIndex(m => m.key === activeMarker.key) : -1;
  const markerDay = activeMarker && new Date(activeMarker.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  // Health score: up is good. Under a point is "no change".
  const scoreTag = (delta) => {
    const flat = Math.abs(delta) < 1;
    return <span className={`delta ${flat ? '' : delta > 0 ? 'good' : 'bad'}`}>{flat ? '–' : `${delta > 0 ? '▲' : '▼'}${Math.round(Math.abs(delta))}`}</span>;
  };
  const isEvent = activeMarker?.kind === 'event';
  const eventLine = isEvent && markerEffect && (
    markerEffect.pending ? <span>Next day not in yet</span>
      : !markerEffect.score ? <span>Next day not logged</span>
      : <>
        <span>Next day <b>{markerEffect.score.next}%</b> {scoreTag(markerEffect.score.delta)} vs usual {Math.round(markerEffect.score.usual)}%</span>
        {markerEffect.movers.slice(0, isDesktop ? 2 : 1).map(e => <b key={e.sym.id}>{e.sym.name} {deltaTag(e.delta, undefined, isWellbeing(e.sym))}</b>)}
      </>
  );
  const patternText = isEvent && markerEffect?.pattern && (
    <> · usually {markerEffect.pattern.delta <= -1 ? `${Math.round(-markerEffect.pattern.delta)} pts lower` : markerEffect.pattern.delta >= 1 ? `${Math.round(markerEffect.pattern.delta)} pts higher` : 'no different'} the next day ({markerEffect.pattern.n} times before)</>
  );
  const markerChip = activeMarker && markerEffect && (
    <button className={`is-effect${isEvent ? ' event' : ''}`} disabled={chartMarkers.length < 2} onClick={nextMarker}
      aria-label={chartMarkers.length > 1 ? 'Insights, show the next marker' : undefined}
      title={isEvent
        ? 'The health score the day after, against the days in the two weeks before that had no logged event.'
        : 'Up to 30 days before the change against up to 30 days since, stopping at any other protocol change. Only clear changes are listed.'}>
      <span className="body">
        <span className="mark" />
        <span className="txt">
          <span className="movers">
            {isEvent ? eventLine
              : markerEffect.status === 'early' ? <span>Too early to tell</span>
              : markerEffect.status === 'crowded' ? <span>Too close to another change to tell</span>
              : markerEffect.movers.length === 0 ? <span>No clear change in any symptom</span>
              : markerEffect.movers.slice(0, isDesktop ? 3 : 2).map(e => (
                <b key={e.sym.id}>{e.sym.name} {deltaTag(e.delta, undefined, isWellbeing(e.sym))}</b>
              ))}
          </span>
          <span className="since">
            {isEvent ? <>{activeMarker.label} · {markerDay}{patternText}</> : <>since {sinceText} · {markerDay}</>}
            {chartMarkers.length > 1 && <small> · {markerIndex + 1} of {chartMarkers.length}</small>}
          </span>
        </span>
      </span>
      {chartMarkers.length > 1 && <span className="next"><svg viewBox="0 0 24 24"><path d="M9 18l6-6-6-6" /></svg></span>}
    </button>
  );

  const healthScoreTile = (
    <HealthScoreCompact
      score={null}
      rollingAvg={healthScore.rollingAvg}
      delta={healthScoreDelta}
      deltaLabel={`vs prev ${timeframe}`}
      caption={isDesktop ? null : scrubDate}
      inspectValue={hsInspectValue}
      showOnGraph={healthScoreVisible}
      onToggleGraph={() => {
        if (healthScoreVisible && primarySeriesId !== '__healthScore__') {
          setPrimarySeriesId('__healthScore__');
        } else if (healthScoreVisible && primarySeriesId === '__healthScore__') {
          setShowHealthScore(false);
        } else {
          setShowHealthScore(true);
          setPrimarySeriesId('__healthScore__');
        }
        haptic('light');
      }}
    />
  );

  // ── Mobile: the window (or the scrubbed day) on top, one tile per series, range controls at the bottom by the thumb ──
  // The flare (if any) under the crosshair, and which day of it this is
  const scrubFlare = touchX !== null && dates[touchX]
    ? windowFlares.find((f) => touchX >= f.a && touchX <= f.b) || null
    : null;
  const scrubFlareDay = scrubFlare ? dayDiff(scrubFlare.start, dates[touchX]) + 1 : null;
  const mobileHead = (
    <div className={`is-mdate${scrubDate ? ' on' : ''}`}>
      <b>{scrubDate || dateWindowLabel}</b>
      {scrubFlare && showFlares
        ? <span className="is-flaring"><i aria-hidden="true" />Flaring</span>
        : <span>{scrubDate ? dateWindowLabel : `${timeframe}-day avg`}</span>}
    </div>
  );
  const tileUnit = (unit) => (unit === '/5' ? '' : unit === '%' ? '%' : unit ? ` ${unit}` : '');
  // Flares in this window: how many and how many days; while scrubbing a flare day, which day of it.
  // Tapping it shows or hides the amber bands.
  const flareTile = windowFlares.length > 0 && (
    <button className={`is-tile flares${showFlares ? ' on' : ''}`} style={{ '--c': '#fcd34d' }}
      aria-pressed={showFlares} onClick={() => { setShowFlares(v => !v); haptic('light'); }}>
      <span className="name">Flares</span>
      {scrubFlare
        ? <><b>Day {scrubFlareDay}</b><span className="sub">{scrubFlare.ongoing ? 'so far' : `of ${scrubFlare.days}`}</span></>
        : <><b>{windowFlares.length}</b><span className="sub">{flareDaysInWindow} {flareDaysInWindow === 1 ? 'day' : 'days'}</span></>}
    </button>
  );
  // Sleep and Steps (Garmin): the window's average, or the scrubbed day's value with the average under it.
  // Tapping one shows or hides its overlay, like the Flares tile.
  const windowAvg = (vals) => {
    const v = (vals || []).filter(x => x !== null && x !== undefined);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  // Phone: the Health tile is drawn on its own (a show/hide tile), not as a series tile
  const seriesTileItems = isDesktop ? legendItems.items : legendItems.items.filter(it => it.id !== '__healthScore__');
  const tileCountGuess = seriesTileItems.length + (hsInspectValues && !isDesktop ? 1 : 0) + (hasSleepData ? 1 : 0) + (hasStepsData ? 1 : 0)
    + (windowFlares.length > 0 ? 1 : 0) + (!isDesktop ? 1 : 0);
  const fmtSteps = (v) => (v === null || v === undefined ? '--' : v >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(Math.round(v)));
  const overlayTile = (key, name, color, on, toggle, vals, fmt) => {
    const avg = windowAvg(vals);
    // Scrubbed value = the selected day's own value (on 3M/6M the bar under it is that stretch's average)
    const day = scrubDate ? vals[touchX] : null;
    return (
      <button key={key} className={`is-tile toggle${on ? ' on' : ''}`} style={{ '--c': color }}
        aria-pressed={on} onClick={() => { toggle(v => !v); haptic('light'); }}>
        <span className="name">{name}</span>
        <b>{fmt(scrubDate ? day : avg)}</b>
        <span className="sub">{scrubDate ? `avg ${fmt(avg)}` : on ? 'average' : 'tap to show'}</span>
      </button>
    );
  };
  // Phone: Health is a show/hide tile like Sleep and Steps. On = tinted tile and a solid line; off = dashed tile, no line.
  // With nothing else on the chart it stays on (an empty chart says nothing).
  const hsTile = (() => {
    if (isDesktop || !hsInspectValues) return null;
    const vals = interpolateSmallGaps(hsInspectValues).filter(v => v !== null && v !== undefined);
    const avg = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
    const day = scrubDate ? hsInspectValues[touchX] : null;
    const shown = scrubDate ? (day !== null && day !== undefined ? Math.round(day) : null) : avg;
    const on = healthScoreVisible;
    const fmt = (v) => (v === null || v === undefined ? '--' : String(v));
    let sub;
    if (scrubDate) sub = <>avg {fmt(avg)}%</>;
    else if (!on) sub = 'tap to show';
    else if (healthScoreDelta !== null) sub = <>{scoreTag(healthScoreDelta)} vs prev</>;
    else sub = 'average';
    return (
      <button key="health" className={`is-tile toggle${on ? ' on' : ''}`} style={{ '--c': HEALTH_SCORE_COLOR }}
        aria-pressed={on} onClick={() => {
          haptic('light');
          if (!hasAnySeries) return;
          if (on && primarySeriesId === '__healthScore__') {
            setPrimarySeriesId([...selectedSupplements, ...selectedSymptoms, ...selectedSleepMetrics][0] || '');
          }
          setShowHealthScore(!on);
        }}>
        <span className="name">{tileCountGuess >= 4 ? 'Health' : 'Health Score'}</span>
        <b>{fmt(shown)}{shown !== null && <small>%</small>}</b>
        <span className="sub">{sub}</span>
      </button>
    );
  })();
  const sleepTile = hasSleepData && overlayTile('sleep', 'Sleep', OVERLAY_SLEEP_COLOR, sleepOverlayOn, setShowSleepOverlay,
    overlaySleepRaw, (v) => (v === null || v === undefined ? '--' : String(Math.round(v))));
  const stepsTile = hasStepsData && overlayTile('steps', 'Steps', OVERLAY_STEPS_COLOR, stepsOverlayOn, setShowStepsOverlay,
    overlayStepsRaw, fmtSteps);
  // Phone: a dashed + Add tile at the end of the numbers opens "Add to chart" (v7.26.0, replaced the + Add pill)
  // When the tiles already fill their last row, the Add tile would sit alone on a new row: there it is a slim full-width strip
  const tilesBeforeAdd = seriesTileItems.length + (hsTile ? 1 : 0) + (sleepTile ? 1 : 0) + (stepsTile ? 1 : 0) + (flareTile ? 1 : 0);
  const addSlim = tilesBeforeAdd >= 4 && tilesBeforeAdd % 4 === 0;
  // Always there on the phone: the Add page is also where items come off the chart (v7.33.0, no pills row)
  const addFull = selectedSupplements.length >= 3 && selectedSymptoms.length >= 3;
  const addTile = !isDesktop && (
    <button className={`is-tile is-add-tile${addSlim ? ' slim' : ''}`} aria-label={addFull ? 'Edit chart' : 'Add to chart'} onClick={() => { setShowAdd(true); haptic('light'); }}>
      {addFull
        ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10" /></svg>
        : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>}
      <span>{addFull ? 'Edit' : 'Add'}</span>
    </button>
  );
  const tileCount = tilesBeforeAdd + (addTile ? 1 : 0);
  const readoutTiles = tileCount > 0 && (
    <div className={`is-tiles${tileCount >= 4 ? ' dense' : ''}`}>
      {hsTile /* Health always holds the first spot, on or off */}
      {seriesTileItems.map((it) => {
        const fixed = it.unit === '/5';
        const avgVal = averageItems.items.find(a => a.id === it.id)?.val ?? null;
        const sym = selectedSymptoms.includes(it.id) ? chartSymptoms.find(x => x.id === it.id) : null;
        const isHs = it.id === '__healthScore__';
        const val = fmtVal(it.val, fixed);
        let sub;
        if (scrubDate) sub = <>avg {fmtVal(avgVal, fixed)}{tileUnit(it.unit)}</>;
        else if (sym && symptomDeltas[it.id] !== null && symptomDeltas[it.id] !== undefined) sub = <>{deltaTag(symptomDeltas[it.id], undefined, isWellbeing(sym))} vs prev</>;
        else if (isHs && healthScoreDelta !== null) sub = <>{scoreTag(healthScoreDelta)} vs prev</>;
        else sub = 'average';
        return (
          <button key={it.id} className={`is-tile${it.id === primarySeriesId ? ' on' : ''}`} style={{ '--c': it.color }} onClick={() => makePrimary(it.id)}>
            <span className="name">{isHs && tileCount >= 4 ? 'Health' : it.name}</span>
            <b>{val}{val !== '--' && tileUnit(it.unit) && <small>{tileUnit(it.unit)}</small>}</b>
            <span className="sub">{sub}</span>
          </button>
        );
      })}
      {sleepTile}
      {stepsTile}
      {flareTile}
      {addTile}
    </div>
  );
  const chevron = (d) => <svg viewBox="0 0 24 24"><path d={d} /></svg>;
  const mobileRange = (
    <div className="is-mfoot">
      <button className="is-arrow" onClick={stepBack} disabled={startOffset >= maxOffset} aria-label="Earlier">{chevron('M15 18l-6-6 6-6')}</button>
      <div className="dn-seg">
        {TIMEFRAMES.map(tf => (
          <button key={tf.days} className={timeframe === tf.days ? 'on' : ''} onClick={() => { setTimeframe(tf.days); haptic('light'); }}>{tf.label}</button>
        ))}
      </div>
      <button className="is-arrow" onClick={stepForward} disabled={startOffset === 0} aria-label="Later">{chevron('M9 18l6-6-6-6')}</button>
    </div>
  );

  // ── Render ──

  return (
    <div className={`is${isDesktop ? ' desktop' : ''}`}>
      {addPanel}
      {supplementPickerPanel}
      {symptomPickerPanel}
      {sleepPickerPanel}
      {isDesktop && barSlot && createPortal(rangeControls, barSlot)}

      {isDesktop ? (
        /* ── Desktop: series panel (left) + chart (right) ── */
        <div style={{ display: 'flex', height: 'calc(71vh - 135px)', minHeight: '260px', marginBottom: '16px' }}>
          <div style={{ width: '300px', flexShrink: 0, paddingRight: '20px', borderRight: '1px solid rgba(255,255,255,0.07)', overflowY: 'auto' }}>
            {valuesCaption}
            {healthScoreTile}
            <div className="is-gap" />
            {seriesChips}
          </div>
          <div style={{ flex: 1, minWidth: 0, paddingLeft: '12px', height: '100%', display: 'flex', flexDirection: 'column' }}>
            <div ref={chartContainerRef} style={{ flex: 1, minHeight: 0, touchAction: 'none' }}>
              <svg ref={svgRef} width="100%" height="100%" viewBox={`0 0 ${W} ${H}`}
                onMouseMove={handleMouseMove} onMouseLeave={handleMouseLeave}
                style={{ display: 'block' }}
              >
                {chartSVGContent}
              </svg>
            </div>
            {markerChip}
          </div>
        </div>
      ) : (
        /* ── Mobile: vertical stack ── */
        <div style={{ marginBottom: '16px' }}>
          {mobileHead}
          {readoutTiles}
          <div style={{ touchAction: 'none' }}>
            <svg ref={svgRef} width="100%" viewBox={`0 0 ${W} ${H}`}
              onMouseMove={handleMouseMove} onMouseLeave={handleMouseLeave}
              onTouchStart={e => { e.preventDefault(); const t = e.touches[0]; setTouchX(getSnappedIndex(t.clientX)); }}
              onTouchMove={e => { e.preventDefault(); const t = e.touches[0]; setTouchX(getSnappedIndex(t.clientX)); }}
              onTouchEnd={() => setTouchX(null)}
              style={{ display: 'block' }}
            >
              {chartSVGContent}
            </svg>
          </div>
          {/* Pinned above the dock, out of the scrolling page (a transformed ancestor would unpin a fixed child) */}
          {createPortal(mobileRange, document.body)}
        </div>
      )}
    </div>
  );
}
