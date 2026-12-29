// The easy-mode landing screen: a snapshot of how things are going (health, sleep and wellbeing
// for today, 7 or 30 days, the last 30 days as one edge-to-edge chart with flare
// days in red), and under it the grid of quick actions, all
// within reach of the thumb. Purely presentational: every button calls a handler App already
// owns, and nothing here writes to a store.

import { GuideCard } from './Guide';
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { solar } from './solarIcons';
import { springs, reducedMotion } from './motion';
import { primeKeyboard } from '../utils/primeKeyboard';
import { FACTORS_LABEL } from '../utils/labels';
import { snapshotChart, spanValue } from '../utils/homeStats';
import { haptic } from '../utils/helpers';
import { SHORTCUT_GROUPS, TONES, loadShortcuts, saveShortcuts, swapShortcut, loadTones, saveTones, PROGRESS_STYLES, DONE_LOOKS, loadLook, saveLook } from '../utils/homeShortcuts';
import { FLARES_TO_LEARN } from '../utils/flareCheck';
import './home.css';

// Garmin dates a night by the morning you woke up, so today's date is last night.
function sleepWhen(date) {
  const [y, m, d] = date.split('-').map(Number);
  const night = new Date(y, m - 1, d), now = new Date();
  const age = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - night) / 864e5);
  return { label: age <= 0 ? 'Last night' : night.toLocaleDateString([], { month: 'short', day: 'numeric' }), stale: age >= 2 };
}

// Today / 7 days / 30 days for the numbers on top, kept per device.
const SPANS = [[1, 'Today'], [7, '7-day avg'], [14, '14-day avg'], [30, '30-day avg']];
// v2: the default became 14 days (Dec 2026), so a choice saved under v1 doesn't keep phones on 7.
const SPAN_KEY = 'homeSpan_v2';
const loadSpan = () => { try { const n = Number(localStorage.getItem(SPAN_KEY)); return SPANS.some(([v]) => v === n) ? n : 14; } catch { return 14; } };

// The change against the span before, as a small raised ▲3 / ▼5 (higher is better for all three).
const Change = ({ v }) => (v ? (
  <em className={`hm-chg ${v > 0 ? 'up' : 'dn'}`} aria-label={`${v > 0 ? 'up' : 'down'} ${Math.abs(v)}`}>
    <span aria-hidden="true" />{Math.abs(v)}
  </em>
) : null);

// One list on the flare pattern sheet. Tapping a row cycles: learned → always → never → learned.
const NEXT_SIGN = { undefined: 'always', always: 'never', never: null };
function PatternRows({ title, rows, muted = false, onSign }) {
  if (!rows.length) return null;
  const top = Math.max(...rows.map((r) => r.w), 1);
  return (
    <>
      <h6 className="u-sec">{title}</h6>
      {rows.slice(0, 8).map(({ s, w }) => (
        <button key={s.id} type="button" className={`hm-fp-row${muted ? ' muted' : ''}`} onClick={() => { haptic('light'); onSign?.(s.id, NEXT_SIGN[s.flareSign]); }}>
          <span className="hm-fp-name">{s.kind === 'wellbeing' ? `Low ${s.name.toLowerCase()}` : s.name}</span>
          <span className="hm-fp-bar"><i style={{ width: `${Math.round((w / top) * 100)}%` }} /></span>
          <span className="hm-fp-tag">{s.flareSign === 'always' ? 'Always' : s.flareSign === 'never' ? 'Never' : ''}</span>
        </button>
      ))}
    </>
  );
}

// A rounded square traced clockwise from the top middle, for the Edge progress style (0-100 box).
const EDGE = (() => { const i = 1.4, W = 100 - 2 * i, R = 11.5 - i, e = i + W; return `M50 ${i}H${e - R}A${R} ${R} 0 0 1 ${e} ${i + R}V${e - R}A${R} ${R} 0 0 1 ${e - R} ${e}H${i + R}A${R} ${R} 0 0 1 ${i} ${e - R}V${i + R}A${R} ${R} 0 0 1 ${i + R} ${i}Z`; })();
const dash = (f) => (f >= 1 ? '101 0' : `${f * 100} 101`);

const shortDate = (d) => d.toLocaleDateString([], { month: 'short', day: 'numeric' });

// The graph card, at the top of Home: the picked number's name (children, with a › to say it
// opens that page) and the span dropdown (control) over that number's daily values for the span
// (14 days for Today): a violet line over a fading violet fill, the usual as a dashed line, and
// flare days in the same violet made darker (black over it) that fades back further down. The
// three numbers (footer) sit along the bottom and switch the graph. A tap anywhere else opens the
// picked number's page (one full-card button under the header and footer, so no button nests).
function HealthChart({ values, flares, usual, onClick, label, control, footer, children }) {
  const id = `hc${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const c = snapshotChart(values, flares, usual);
  return (
    <div className="hm-chart">
      <button type="button" className="hm-chart-hit" onClick={onClick} aria-label={`${label}, last ${values.length} days`} />
      <div className="hm-chart-hd">
        <span className="hm-chart-num" aria-hidden="true">{children}</span>
        {control}
      </div>
      <span className="hm-plot">
        {c && (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#a78bfa" stopOpacity=".38" />
                <stop offset="1" stopColor="#a78bfa" stopOpacity=".04" />
              </linearGradient>
              {/* Flare shading runs from the line down, so it shows however low the line sits */}
              <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#000" stopOpacity=".5" />
                <stop offset=".35" stopColor="#000" stopOpacity=".45" />
                <stop offset="1" stopColor="#000" stopOpacity=".08" />
              </linearGradient>
              <clipPath id={`${id}u`}><path d={c.area} /></clipPath>
            </defs>
            {c.usualY != null && <line className="usual" x1="0" x2="100" y1={c.usualY} y2={c.usualY} />}
            <path d={c.area} fill={`url(#${id}f)`} />
            {c.flares.length > 0 && (
              <g clipPath={`url(#${id}u)`} fill={`url(#${id}g)`}>
                {c.flares.map((r) => <rect key={r.x0} x={r.x0} y={r.top} width={r.x1 - r.x0} height={100 - r.top} />)}
              </g>
            )}
            <path d={c.line} className="ln" />
          </svg>
        )}
      </span>
      {footer}
    </div>
  );
}

// Before noon (the same cutover the symptom lists use), re-checked at noon and midnight and
// whenever the app comes back to the front, so a Home left open flips on its own.
function useMorning() {
  const [morning, setMorning] = useState(() => new Date().getHours() < 12);
  useEffect(() => {
    let t;
    const check = () => {
      const now = new Date();
      setMorning(now.getHours() < 12);
      const next = new Date(now);
      next.setHours(now.getHours() < 12 ? 12 : 24, 0, 1, 0);
      clearTimeout(t);
      t = setTimeout(check, next - now);
    };
    check();
    const onVis = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', onVis); };
  }, []);
  return morning;
}

export default function Home({
  ampm,               // trackingMode is 'ampm': Check-in shows a sun before noon, a moon after
  stats,              // { health, sleep, supplements, trends, flares } from utils/homeStats.js
  flare,              // { since } while the latest flare answer says "in a flare", else null
  flareModel,         // learned flare pattern (utils/flareCheck.js learnFlarePattern), for the Flare bar
  onFlareSign,        // (symptomId, 'always' | 'never' | null): override an item in the pattern
  showPattern,        // the flare pattern sheet is open (App: also opened from the Flare pop-up)
  setShowPattern,
  onEndFlare,
  onStartFlare,
  onSleep,            // the Sleep reading, and the Sleep shortcut
  onWellbeing,        // the Wellbeing reading: the wellbeing list
  onProgress,         // the chart, and the Progress shortcut
  onSimpleChecklist,  // the Pills shortcut
  // Grid
  onRapidEntry,
  onTalkMode,
  onFactors,
  onManage,
  onNote,
  onBloodPressure,
  onMore,
  // Extra shortcut choices
  onAdHoc,
  onBpReadings,
  onCalendar,
  onCopyData,
  onSymptoms,         // Edit symptoms, opened on AM before noon and PM after (in AM/PM mode)
  onToast,            // ({ message, onUndo }) for the Undo after a swap
  guide,              // { state, steps, onHide } during the first week: Getting started stands in for the numbers
  progress,           // today's { checkin: { [periodId]: { n, all } }, pills: { n, all } } for the clock rings
}) {
  const morning = useMorning();
  const rootRef = useRef(null);
  const [ending, setEnding] = useState(false);   // the End flare sheet
  const flareSince = flare ? new Date(`${flare.since}T12:00:00`) : null;
  const flareDay = flareSince ? Math.max(1, Math.round((new Date().setHours(12, 0, 0, 0) - flareSince) / 864e5) + 1) : null;

  // The numbers on top cover the span picked top right: today, the last 7 days (default) or 30.
  // The dashed line on the chart is the usual: the average of the 29 days before today.
  const { sleep, sleepError, trends = {}, flares = [] } = stats;
  const [span, setSpan] = useState(loadSpan);
  // The chart covers the span picked (Today shows 14 days, since one day makes no line).
  const chartDays = span === 1 ? 14 : span;
  const chartFlares = flares.slice(-chartDays);
  const night = sleep ? sleepWhen(sleep.date) : null;
  // The three numbers along the bottom of the card; the picked one is graphed. Home always opens
  // on Health. Tapping the graph opens the picked one's page.
  const metrics = [
    { id: 'health', name: 'Health', series: trends.tracking, open: onProgress, page: 'Progress' },
    { id: 'wellbeing', name: 'Wellbeing', series: trends.wellbeing, open: onWellbeing, page: 'Wellbeing' },
    { id: 'sleep', name: 'Sleep', series: trends.sleep, open: onSleep, page: 'Sleep',
      note: sleepError || (night?.stale ? `to ${night.label}` : span === 1 ? 'last night' : null), dim: night?.stale },
  ].map((m) => {
    const v = spanValue(m.series, m.span ?? span);
    return { ...m, v, dim: m.dim ?? v.stale };
  });
  const [graphOf, setGraphOf] = useState('health');
  const picked = metrics.find((m) => m.id === graphOf) || metrics[0];
  const month = (picked.series || []).slice(-chartDays);
  const past = (picked.series || []).slice(-30, -1).filter((v) => v != null);
  const usual = past.length >= 5 ? Math.round(past.reduce((a, b) => a + b, 0) / past.length) : null;

  // Check-in and Pills show how much of today is done (style A-E, picked on the swap sheet). In AM/PM
  // mode the check-in counts the half of the day on screen (the sun or the moon).
  const perCheckin = progress?.checkin || {};
  const ring = {
    checkin: ampm ? perCheckin[morning ? 'morning' : 'evening']
      : Object.values(perCheckin).reduce((t, x) => ({ n: t.n + x.n, all: t.all + x.all }), { n: 0, all: 0 }),
    pills: progress?.pills,
  };
  const [look, setLookState] = useState(loadLook);
  const setLook = (k, v) => { const next = { ...look, [k]: v }; setLookState(next); saveLook(next); haptic('light'); };
  const checkinDone = !!ring.checkin?.all && ring.checkin.n >= ring.checkin.all;
  // The AM check-in done before noon: Check-in would carry on into PM, so it asks first.
  const pmLeft = perCheckin.evening && perCheckin.evening.n < perCheckin.evening.all;
  const [askPm, setAskPm] = useState(false);

  // Every button that can sit on Home. The first five slots are the person's pick (hold one to
  // swap it); More is always the sixth. Tints follow the slot, so the top row stays violet.
  const catalog = {
    checkin: {
      icon: checkinDone && look.done === 'box' ? 'duoCheckin' : checkinDone && look.done === 'tick' ? 'tick' : ampm ? (morning ? 'duoSun' : 'duoMoon') : 'duoCheckin',
      label: 'Check-in',
      onClick: () => (ampm && morning && checkinDone && pmLeft ? setAskPm(true) : onRapidEntry()),
    },
    pills: { icon: 'duoPills', label: 'Pills', onClick: onSimpleChecklist },
    bp: { icon: 'duoBp', label: 'BP', onClick: onBloodPressure },
    note: { icon: 'duoNote', label: "Day's note", onClick: () => { primeKeyboard(); onNote(); } },
    habits: { icon: 'duoHabits', label: FACTORS_LABEL, onClick: onFactors },
    adhoc: { icon: 'duoAdhoc', label: 'Ad hoc pill', onClick: onAdHoc },
    talk: { icon: 'duoTalk', label: 'Talk', onClick: onTalkMode },
    progress: { icon: 'duoProgress', label: 'Progress', onClick: onProgress },
    sleep: { icon: 'duoSleep', label: 'Sleep', onClick: onSleep },
    bpReadings: { icon: 'duoBpList', label: 'BP readings', onClick: onBpReadings },
    manage: { icon: 'manage', label: 'Manage', onClick: onManage },   // every list: open it, or + to add
    symptoms: { icon: 'symptoms', label: 'Symptoms', onClick: () => onSymptoms?.(morning ? 'morning' : 'evening') },
    calendar: { icon: 'duoCalendar', label: 'Calendar', onClick: onCalendar },
    copy: { icon: 'duoCopyAi', label: 'Copy for AI', onClick: onCopyData },
    // Flare: "Learning" until three flares are known, red while one is on. Tap starts one (the
    // first time it says what it's for) or asks before ending it, so one tap can't end it.
    flare: flare
      ? { icon: 'duoFlare', label: `Flaring · d${flareDay}`, red: true, onClick: () => setEnding(true) }
      : { icon: 'duoFlare', label: flareModel && !flareModel.learned ? 'Learning' : 'Flare', onClick: onStartFlare },
  };
  const learnedFlares = Math.min(flareModel?.flares ?? 0, FLARES_TO_LEARN);
  const [slots, setSlots] = useState(loadShortcuts);
  // Each slot's color: Dark, Violet or Light, picked on the swap sheet (top row starts violet).
  const [tones, setTones] = useState(loadTones);
  const setTone = (slot, t) => { const next = tones.map((x, i) => (i === slot ? t : x)); setTones(next); saveTones(next); haptic('light'); };
  const actions = [
    ...slots.map((id, i) => ({ id, slot: i, tone: tones[i], ...catalog[id] })),
    { id: 'more', icon: 'duoMore', label: 'More', onClick: onMore },
  ];

  // Arriving on Home the photographs settle in and the actions spring up one after another.
  // Coming back from Advanced the shatter holds Home invisible (html.fx-hold) until its tiles
  // land on the photographs; the grid then fades up gently instead of appearing all at once.
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el || reducedMotion()) return;
    const html = document.documentElement;
    const acts = [...el.querySelectorAll('.hm-act')];
    if (html.classList.contains('fx-hold')) {
      acts.forEach((b) => { b.style.opacity = '0'; });
      const reveal = () => acts.forEach((b, i) => {
        b.style.opacity = '';
        b.animate([{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }],
          { duration: 420, delay: 80 + i * 40, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'backwards' });
      });
      const mo = new MutationObserver(() => {
        if (!html.classList.contains('fx-hold')) { mo.disconnect(); reveal(); }
      });
      mo.observe(html, { attributes: true, attributeFilter: ['class'] });
      return () => mo.disconnect();
    }
    const cs = springs.card(), bs = springs.btn();
    el.querySelectorAll('.hm-snap').forEach((c, i) => c.animate(
      [{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }],
      { duration: cs.ms, delay: i * 60, easing: cs.easing, fill: 'backwards' }));
    acts.forEach((b, i) => b.animate(
      [{ opacity: 0, transform: 'translateY(60px) scale(.86)' }, { opacity: 1, transform: 'none' }],
      { duration: bs.ms, delay: 120 + i * 45, easing: bs.easing, fill: 'backwards' }));
  }, []);

  // Hold a shortcut to swap it: after a short hold the tiles sink back and the sheet of every
  // choice rises over them; slide onto one and let go to put it in that slot. Letting go off the
  // sheet (or back on the held button) after dragging changes nothing. Letting go without moving
  // leaves the sheet open, so a choice can be tapped instead.
  const [pick, setPick] = useState(null);   // { slot, over } while the sheet is up
  const press = useRef(null);
  const swallowUntil = useRef(0);   // the click that ends a hold is not a tap
  const gridRef = useRef(null);
  const [sheetBottom, setSheetBottom] = useState(0);
  useEffect(() => () => clearTimeout(press.current?.timer), []);

  const commit = (slot, id) => {
    const before = slots;
    const next = swapShortcut(before, slot, id);
    if (next === before) return;
    setSlots(next); saveShortcuts(next);
    haptic('success');
    const was = catalog[before[slot]].label, now = catalog[id].label;
    onToast?.({
      message: before.includes(id) ? `${now} and ${was} traded places` : `${was} swapped for ${now}`,
      onUndo: () => { setSlots(before); saveShortcuts(before); },
    });
  };
  const overAt = (x, y) => document.elementFromPoint(x, y)?.closest('[data-shortcut]')?.dataset.shortcut ?? null;

  const onActDown = (a) => (e) => {
    if (a.slot == null || pick) return;
    const start = { x: e.clientX, y: e.clientY };
    // Keep the finger's moves on this button once it leaves it (touch does this anyway).
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    press.current = {
      start, id: e.pointerId, moved: false,
      timer: setTimeout(() => {
        const grid = gridRef.current;
        setSheetBottom(grid ? grid.offsetParent.clientHeight - grid.offsetTop + 8 : 0);
        press.current.armed = true;
        haptic('medium');
        setPick({ slot: a.slot, over: null });
      }, 420),
    };
  };
  const onActMove = (e) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    if (!p.armed) {
      if (Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) > 10) { clearTimeout(p.timer); press.current = null; }
      return;
    }
    if (Math.hypot(e.clientX - p.start.x, e.clientY - p.start.y) > 12) p.moved = true;
    const over = overAt(e.clientX, e.clientY);
    setPick((cur) => {
      if (!cur || cur.over === over) return cur;
      if (over) haptic('light');
      return { ...cur, over };
    });
  };
  const onActUp = (e) => {
    const p = press.current;
    if (!p || e.pointerId !== p.id) return;
    clearTimeout(p.timer);
    press.current = null;
    if (!p.armed) return;
    swallowUntil.current = Date.now() + 700;
    const over = overAt(e.clientX, e.clientY);
    if (over) { commit(pick.slot, over); setPick(null); }
    else if (p.moved) setPick(null);
    // A hold with no drag keeps the sheet up for a tap.
  };
  const onActCancel = () => {
    const p = press.current;
    if (!p) return;
    clearTimeout(p.timer);
    press.current = null;
    if (p.armed) { swallowUntil.current = Date.now() + 700; setPick(null); }
  };
  const onActClick = (a) => () => {
    if (Date.now() < swallowUntil.current) return;
    if (pick) { setPick(null); return; }
    a.onClick?.();
  };

  return (
    <div className={`hm${pick ? ' picking' : ''}`} ref={rootRef}>
{guide ? <GuideCard {...guide} /> : (
      <section className="hm-snap" aria-label="How you're doing">
        <HealthChart
          values={month}
          flares={chartFlares}
          usual={usual}
          onClick={picked.open}
          label={`${picked.name} ${picked.v.value == null ? 'no score yet' : `${picked.v.value}%`}. Open ${picked.page}`}
          control={(
            <label className="hm-span">
              <select value={span} aria-label="Show" onChange={(e) => { const n = Number(e.target.value); setSpan(n); try { localStorage.setItem(SPAN_KEY, String(n)); } catch { /* private mode */ } }}>
                {SPANS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <span aria-hidden="true">{SPANS.find(([v]) => v === span)[1]}<svg viewBox="0 0 12 12"><path d="M3 4.5 6 7.5 9 4.5" /></svg></span>
            </label>
          )}
          footer={(
            <div className="hm-reads" role="group" aria-label="Graph">
              {metrics.map((m) => (
                <button key={m.id} type="button" className={m.id === picked.id ? 'on' : ''} aria-pressed={m.id === picked.id} onClick={() => setGraphOf(m.id)}>
                  <small>{m.note ? `${m.name} · ${m.note}` : m.name}</small>
                  <b className={m.dim ? 'stale' : ''}>{m.v.value == null ? '–' : <>{m.v.value}<i>%</i><Change v={m.v.change} /></>}</b>
                </button>
              ))}
            </div>
          )}
        >
          <span className="hm-lbl">{picked.name}<svg viewBox="0 0 12 12"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg></span>
        </HealthChart>
      </section>
      )}

      {/* Flare bar, only when the Flare button has been swapped off Home. Red while a flare is on (tap to end, asked, so one tap can't end it);
          otherwise tap to start one (the first time it says what it's for). Right side: the pattern
          learned from the person's answers, or how far it has got. */}
      {!slots.includes('flare') && <div className={`hm-flare${flare ? ' on' : ''}`}>
        <button type="button" className="hm-flare-main" onClick={flare ? () => setEnding(true) : onStartFlare}>
          <svg viewBox="0 0 24 24">{solar.duoFlare}</svg>
          <span>{flare ? `Flaring · day ${flareDay}` : 'Flare'}</span>
        </button>
        <button type="button" className="hm-flare-side" onClick={() => setShowPattern(true)}>
          {flareModel?.learned ? 'Pattern' : `Learning ${learnedFlares}/${FLARES_TO_LEARN}`}
        </button>
      </div>}

      <div className="hm-grid" ref={gridRef}>
        {actions.map((a) => {
          const held = pick && pick.slot === a.slot;
          // While dragging, the held slot previews the choice under the finger; a choice already
          // on Home previews the held button in its own slot (they trade places).
          const preview = pick && pick.over && pick.over !== slots[pick.slot]
            ? (held ? catalog[pick.over] : a.id === pick.over ? catalog[slots[pick.slot]] : null)
            : null;
          const show = preview || a;
          return (
            <button
              key={a.slot ?? a.id}
              type="button"
              aria-label={!preview && ring[a.id]?.all ? `${show.label}, ${ring[a.id].n} of ${ring[a.id].all} done` : undefined}
              className={`hm-act${!preview && ring[a.id]?.all ? ` pg pg-${look.style}` : ''}${show.red ? ' t-red' : a.tone ? ` t-${a.tone}` : ''}${held ? ' held' : ''}${preview ? ' preview' : ''}`}
              onClick={onActClick(a)}
              onPointerDown={onActDown(a)}
              onPointerMove={onActMove}
              onPointerUp={onActUp}
              onPointerCancel={onActCancel}
              onContextMenu={(e) => e.preventDefault()}
            >
              {(() => {
                const r = !preview && ring[a.id];
                const icon = <svg viewBox="0 0 24 24">{solar[show.icon]}</svg>;
                if (!r?.all) return icon;
                const f = Math.min(r.n / r.all, 1);
                const badge = a.id === 'checkin' && checkinDone && look.done === 'badge' && <i className="hm-badge" aria-hidden="true" />;
                if (look.style === 'C') return (
                  <i className="hm-dial">
                    <svg className="hm-ring" viewBox="0 0 44 44" aria-hidden="true">
                      <circle cx="22" cy="22" r="20.5" pathLength="100" />
                      {r.n > 0 && <circle cx="22" cy="22" r="20.5" pathLength="100" className="on" strokeDasharray={dash(f)} />}
                    </svg>
                    {icon}{badge}
                  </i>
                );
                return (
                  <>
                    {look.style === 'A' && <i className="hm-pg-sweep" style={{ '--p': `${f * 100}%` }} />}
                    {look.style === 'D' && <i className="hm-pg-fill" style={{ height: `${f * 100}%` }} />}
                    {look.style === 'B' && r.n > 0 && (
                      <svg className="hm-pg-edge" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                        <path d={EDGE} pathLength="100" strokeDasharray={dash(f)} />
                      </svg>
                    )}
                    {look.style === 'E' && <i className="hm-pg-pie" style={{ '--p': `${f * 100}%` }} />}
                    <i className="hm-dial bare">{icon}{badge}</i>
                  </>
                );
              })()}
              <span>{show.label}</span>
            </button>
          );
        })}
      </div>

      {ending && flare && (
        <div className="hm-end">
          <button type="button" className="u-scrim" aria-label="Cancel" onClick={() => setEnding(false)} />
          <div className="u-sheet" role="dialog" aria-label="End flare">
            <h2>Flaring since {shortDate(flareSince)}</h2>
            <p className="hm-end-p">Day {flareDay}.</p>
            <div className="hm-end-acts">
              <button type="button" className="u-btn danger wide" onClick={() => { setEnding(false); onEndFlare(); }}>End flare</button>
              <button type="button" className="u-btn ghost wide" onClick={() => setEnding(false)}>Still flaring</button>
            </div>
          </div>
        </div>
      )}

      {askPm && (
        <div className="hm-end">
          <button type="button" className="u-scrim" aria-label="Cancel" onClick={() => setAskPm(false)} />
          <div className="u-sheet" role="dialog" aria-label="Start PM check-in">
            <h2>AM check-in done</h2>
            <p className="hm-end-p">Start your PM check-in now?</p>
            <div className="hm-end-acts">
              <button type="button" className="u-btn primary wide" onClick={() => { setAskPm(false); onRapidEntry(); }}>Start PM check-in</button>
              <button type="button" className="u-btn ghost wide" onClick={() => setAskPm(false)}>Not now</button>
            </div>
          </div>
        </div>
      )}

      {showPattern && flareModel && (
        <div className="hm-end">
          <button type="button" className="u-scrim" aria-label="Close" onClick={() => setShowPattern(false)} />
          <div className="u-sheet hm-fp" role="dialog" aria-label="Your flare pattern">
            <h2>Your flare pattern</h2>
            {!flareModel.learned && <p className="hm-end-p">Learning · {learnedFlares} of {FLARES_TO_LEARN} flares</p>}
            <PatternRows title="Flare signs" rows={flareModel.pattern} onSign={onFlareSign} />
            <PatternRows title="Not a flare for you" rows={flareModel.notFlare} muted onSign={onFlareSign} />
            <PatternRows title="Never counted" rows={flareModel.ignored.map((s) => ({ s, w: 0 }))} muted onSign={onFlareSign} />
            <p className="hm-fp-tip">Tap: Always (asks on its own) · Never.</p>
          </div>
        </div>
      )}

      {pick && (
        <>
          <div className="hm-pick-dim" onClick={() => setPick(null)} />
          <div className="hm-pick" role="dialog" aria-label={`Swap ${catalog[slots[pick.slot]].label} for`} style={{ bottom: sheetBottom, maxHeight: `calc(100% - ${sheetBottom + 14}px)` }}>
            <div className="hm-pick-head">
              <b>Swap {catalog[slots[pick.slot]].label} for…</b>
              <small>{pick.over && pick.over !== slots[pick.slot] ? catalog[pick.over].label : 'Drag, or tap one'}</small>
            </div>
            <h6 className="u-sec">Color</h6>
            <div className="u-seg hm-pick-tone" role="group" aria-label="Button color">
              {TONES.map((t) => (
                <button key={t.id} type="button" className={tones[pick.slot] === t.id ? 'on' : ''} aria-pressed={tones[pick.slot] === t.id} onClick={() => setTone(pick.slot, t.id)}>
                  <i className={`hm-tone-dot t-${t.id}`} aria-hidden="true" />{t.label}
                </button>
              ))}
            </div>
            {(slots[pick.slot] === 'checkin' || slots[pick.slot] === 'pills') && (
              <>
                <h6 className="u-sec">Progress</h6>
                <div className="u-seg hm-pick-tone" role="group" aria-label="Progress style">
                  {PROGRESS_STYLES.map((t) => (
                    <button key={t.id} type="button" className={look.style === t.id ? 'on' : ''} aria-pressed={look.style === t.id} onClick={() => setLook('style', t.id)}>{t.label}</button>
                  ))}
                </div>
              </>
            )}
            {slots[pick.slot] === 'checkin' && (
              <>
                <h6 className="u-sec">When done</h6>
                <div className="u-seg hm-pick-tone" role="group" aria-label="Check-in when done">
                  {DONE_LOOKS.map((t) => (
                    <button key={t.id} type="button" className={look.done === t.id ? 'on' : ''} aria-pressed={look.done === t.id} onClick={() => setLook('done', t.id)}>
                      <svg className="hm-done-ic" viewBox="0 0 24 24" aria-hidden="true">{solar[t.id === 'box' ? 'duoCheckin' : t.id === 'tick' ? 'tick' : morning ? 'duoSun' : 'duoMoon']}</svg>{t.label}
                    </button>
                  ))}
                </div>
              </>
            )}
            {SHORTCUT_GROUPS.map((g) => (
              <div key={g.name}>
                <h6 className="u-sec">{g.name}</h6>
                <div className="hm-pick-grid">
                  {g.ids.map((id) => {
                    const c = catalog[id];
                    const self = id === slots[pick.slot];
                    return (
                      <button
                        key={id}
                        type="button"
                        data-shortcut={self ? undefined : id}
                        disabled={self}
                        className={`hm-sc${slots.includes(id) ? ' on' : ''}${self ? ' self' : ''}${pick.over === id ? ' sel' : ''}`}
                        onClick={() => { commit(pick.slot, id); setPick(null); }}
                      >
                        <svg viewBox="0 0 24 24">{solar[c.icon]}</svg>
                        <span>{c.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

    </div>
  );
}
