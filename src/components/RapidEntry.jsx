import { GuideTip } from './Guide';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import confetti from 'canvas-confetti';
import './desktopNav.css';
import './rapidEntry.css';
import { CloseButton, useRiseIn, useDragDismiss } from './overlay';
import { slide, back } from './pageSlide';
import { severityColors, NA_SEVERITY } from '../utils/constants';
import { getDateKey, getCurrentTimePeriod, formatDate } from '../utils/helpers';
import { getLastSeverity } from '../utils/listHelpers';
import * as queue from '../voice/checkinQueue';
import { isWellbeing, colorIndex, WELLBEING_LABELS } from '../utils/wellbeing';
import DayBar from './DayBar';
import NavBar from './NavBar';
import { trackingDayStatus } from '../utils/dayStatus';
import { factorKey, isAnswered, isYes, isNo, countOf, noEntry, yesEntry, dailyFactors, factorPeriodId } from '../utils/dailyFactors';
import { needsAsk, nothingCheckedOn } from '../utils/checkinPills';
import { blocksFor, asksSupplements } from '../utils/checkinBlocks';
import SimpleProtocol from './SimpleProtocol';
import { FACTORS_LABEL } from '../utils/labels';
import { subtext } from '../utils/itemNotes';
import { checkinFlareAsk, flareNoteLine, stillFlaringLine, FLARE_ENDED } from '../utils/flareCheck';
import FlareCheck from './FlareCheck';
import { solar } from './solarIcons';
import { primeKeyboard } from '../utils/primeKeyboard';

const ASKED_Y_KEY = 'symptomTracker_askedYesterdayPills';
const FLARE_ASKED_KEY = 'symptomTracker_flareAskedCheckin'; // `${dateKey}-${period}`: Start over doesn't ask again
// The section title screen: fade in, hold the title about a second, fade out. The next part
// swaps in underneath once the screen is fully up.
const SEC_IN_MS = 280;
const SEC_TOTAL_MS = 1600;

// Full-screen, one-symptom-at-a-time logging. Rating jumps to the next unlogged symptom;
// finishing goes straight Home with confetti. Once a day (the last
// period) the active Other factors follow the symptoms: No, or how many.
export default function RapidEntry({
  symptoms, // active symptoms in list order
  entries,
  setEntries,
  selectedDate,
  trackingMode,
  timePeriods,
  quickLog,
  inputItems = [],     // Other factors, asked once a day after the symptoms
  inputEntries = {},
  setInputEntries,
  setCopyToastMessage,
  checkinBlocks,       // per period: which of Symptoms, Wellbeing, Habits, Supplements it asks
  stackItems = [],     // the Supplements block: a last step with the day's unchecked pills
  setStackItems,
  stackEntries = {},
  setStackEntries,
  onSelectDate,  // (date): the day chips move the day being logged
  onAdvanced,    // the switch: the Advanced Tracking list
  onHome,
  backLabel = 'Home',
  instant,       // opened by the switch: no rise-in, it just appears
  dailyNotes,    // for the flare question at the end: "Still flaring?" while a flare is on
  onFlareAnswer, // (line) => void: the flare answer, added to the check-in day's note
  onNote,        // opens the Day's note (NoteModal) over the check-in; phone only
  onClose,
}) {
  const dateKey = getDateKey(selectedDate);
  const entryKey = (symptom, periodId) => queue.entryKey(dateKey, symptom.id, periodId);
  const factors = useMemo(() => (setInputEntries ? dailyFactors(inputItems) : []), [inputItems, setInputEntries]);
  const factorPeriod = factorPeriodId(timePeriods);
  const prevKey = (() => { const d = new Date(selectedDate); d.setDate(d.getDate() - 1); return getDateKey(d); })();
  // A factor card answers for its own day (`_day`): today's in the last period, and in the
  // earlier period (AM) yesterday's, for any factor yesterday left unanswered.
  const factorEntry = (item, dk = dateKey) => inputEntries[factorKey(item._day || dk, item.id)];
  const listFor = (periodId) => {
    const on = blocksFor(checkinBlocks, periodId);
    return [
      // Symptoms first, then Wellbeing, so each part of the check-in comes as one block
      ...queue.listFor(symptoms, periodId).filter((s) => !isWellbeing(s) && on.symptoms),
      ...queue.listFor(symptoms, periodId).filter((s) => isWellbeing(s) && on.wellbeing),
      ...(!on.habits ? [] : periodId === factorPeriod
        ? factors.map((f) => ({ ...f, _factor: true }))
        : factors.filter((f) => !isAnswered(inputEntries[factorKey(prevKey, f.id)])).map((f) => ({ ...f, _factor: true, _day: prevKey }))),
    ];
  };
  const loggedOn = (item, periodId, dk = dateKey) =>
    item._factor ? isAnswered(factorEntry(item, dk)) : !!entries[queue.entryKey(dk, item.id, periodId)];
  const leftIn = (periodId, dk = dateKey) => listFor(periodId).filter((i) => !loggedOn(i, periodId, dk)).length;
  // Start in the current period, or the first other one with anything left if this one is complete
  const startPeriod = (dk) => {
    const now = timePeriods.find((p) => p.id === getCurrentTimePeriod(trackingMode))?.id || timePeriods[0].id;
    if (leftIn(now, dk) > 0) return now;
    return timePeriods.find((p) => leftIn(p.id, dk) > 0)?.id || now;
  };

  const [period, setPeriod] = useState(() => startPeriod(dateKey));
  const list = useMemo(() => listFor(period), [symptoms, factors, period]); // eslint-disable-line react-hooks/exhaustive-deps
  const isLogged = (item) => loggedOn(item, period);

  const [index, setIndex] = useState(() => Math.max(0, list.findIndex((s) => !isLogged(s))));
  const [done, setDone] = useState(() => list.every(isLogged));
  const rootRef = useRef(null);
  useRiseIn(rootRef, instant);
  const dragDismiss = useDragDismiss(rootRef, onHome || onClose, onHome ? 'x' : 'y');
  const current = list[Math.min(index, list.length - 1)];
  const periodLabel = timePeriods.length > 1 ? timePeriods.find((p) => p.id === period)?.label : '';

  // A new day from the week strip starts that day's queue afresh, as opening Rapid entry on it would.
  const firstDay = useRef(dateKey);
  useEffect(() => {
    if (firstDay.current === dateKey) return;
    firstDay.current = dateKey;
    const p = startPeriod(dateKey);
    const l = listFor(p);
    setPeriod(p);
    setIndex(Math.max(0, l.findIndex((s) => !loggedOn(s, p))));
    setDone(l.every((s) => loggedOn(s, p)));
  }, [dateKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The pencil opens the list of whatever is on screen: Habits, Wellbeing or Symptoms
  const editList = !current ? 'symptoms' : current._factor ? 'habits' : isWellbeing(current) ? 'wellbeing' : 'symptoms';
  const foot = onHome && (
    <div className="re-foot">
      <DayBar
        selectedDate={selectedDate}
        onSelect={onSelectDate}
        status={(d) => trackingDayStatus(symptoms, entries, timePeriods, d)}
        onSwitch={() => onAdvanced(editList)}
        switchLabel={editList === 'habits' ? 'Edit habits' : editList === 'wellbeing' ? 'Edit wellbeing' : 'Edit symptoms'}
        switchKind="edit"
      />
    </div>
  );


  const switchPeriod = (periodId) => {
    const next = listFor(periodId);
    setPeriod(periodId);
    setIndex(Math.max(0, next.findIndex((s) => !loggedOn(s, periodId))));
    setDone(false);
  };

  // Next unlogged symptom after `from`, wrapping; -1 when everything else is logged
  const nextUnlogged = (from, skipId) => queue.nextUnlogged(list, isLogged, from, skipId);

  // The Supplements block: after the last item, the day's Pills list split into 'Not taken yet' and
  // 'Marked as taken · review' (utils/checkinPills.js). Yesterday's comes first when nothing was
  // checked at all that day (asked once).
  const [askDays, setAskDays] = useState(null);
  const pillDays = () => {
    if (!setStackEntries) return [];
    const at = (dk) => new Date(`${dk}T12:00:00`);
    const days = [];
    let askedY = null;
    try { askedY = localStorage.getItem(ASKED_Y_KEY); } catch { /* private mode */ }
    if (askedY !== prevKey && asksSupplements(checkinBlocks, timePeriods) && nothingCheckedOn(stackItems, stackEntries, at(prevKey))) {
      days.push(prevKey);
      try { localStorage.setItem(ASKED_Y_KEY, prevKey); } catch { /* private mode */ }  // asked once, not at every check-in
    }
    // Today's: anything unchecked, or anything checked for him (copied from yesterday) not yet looked over
    if (blocksFor(checkinBlocks, period).supplements && needsAsk(stackItems, stackEntries, at(dateKey), { review: true })) days.push(dateKey);
    return days;
  };
  // After the Supplements step: home, or the finish page when the other period still has items
  // Finishing goes straight Home (Home itself: opened from Edit symptoms, closing would land back
  // on the list), with the confetti playing over it. Nate saw no reason for a finish page.
  const leave = () => {
    confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
    setCopyToastMessage('✓ All logged!');
    setTimeout(() => setCopyToastMessage(''), 3000);
    slide('back', onHome || onClose);
  };
  const wrapUp = () => {
    const days = pillDays();
    if (!days.length) return leave();
    return fadeThrough('Supplements', days[0] !== dateKey ? `Yesterday · ${dayLabel(days[0])}` : null, () => setAskDays(days));
  };
  const endAsk = () => {
    if (askDays.length > 1) return setAskDays(askDays.slice(1));
    leave();
  };

  // The flare question comes first when the last item is logged, once per check-in (AM and PM each):
  // "Still flaring?" while a flare is on, else "Would you call this a flare?" when it's due.
  // Checked a render later, so the rating that just finished the check-in counts.
  const [flarePending, setFlarePending] = useState(false);
  const [flareAsk, setFlareAsk] = useState(null);
  useEffect(() => {
    if (!flarePending) return;
    setFlarePending(false);
    const slot = `${dateKey}-${period}`;
    let asked = null;
    try { asked = localStorage.getItem(FLARE_ASKED_KEY); } catch { /* private mode */ }
    const ask = asked !== slot && checkinFlareAsk(symptoms, entries, dailyNotes, selectedDate);
    if (!ask) { finishNow(); return; }
    try { localStorage.setItem(FLARE_ASKED_KEY, slot); } catch { /* private mode */ }
    setFlareAsk(ask);
  }, [flarePending]); // eslint-disable-line react-hooks/exhaustive-deps
  const answerFlare = (ans) => {
    if (ans) {
      const line = ans.ended ? FLARE_ENDED : ans.still ? stillFlaringLine(flareAsk.up) : flareNoteLine({ flare: ans.flare, up: flareAsk.up, causes: ans.causes });
      onFlareAnswer(line);
      setCopyToastMessage(ans.ended ? 'Flare ended' : "Saved to the day's note");
      setTimeout(() => setCopyToastMessage(''), 2250);
    }
    setFlareAsk(null);
    finishNow();
  };
  const flareCard = flareAsk && (
    <FlareCheck
      key={`${dateKey}-${period}`}
      still={flareAsk.kind === 'still' ? flareAsk.since : null}
      up={flareAsk.up}
      learned={!!flareAsk.learned}
      isToday={dateKey === getDateKey(new Date())}
      onAnswer={answerFlare}
      onDismiss={() => answerFlare(null)}
    />
  );

  const finish = () => {
    if (onFlareAnswer) return setFlarePending(true);
    return finishNow();
  };
  const finishNow = () => wrapUp();

  // Moving on to a new part of the check-in (Symptoms → Wellbeing → Habits → Supplements) fades
  // through a screen with that part's title for about a second, so the change is noticed.
  const sectionOf = (item) => (!item ? null : item._factor ? FACTORS_LABEL : isWellbeing(item) ? 'Wellbeing' : 'Symptoms');
  const dayLabel = (dk) => new Date(`${dk}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const [sec, setSec] = useState(null);   // { title, sub, n } while the title screen is up
  const secTimers = useRef([]);
  useEffect(() => () => secTimers.current.forEach(clearTimeout), []);
  const fadeThrough = (title, sub, swap) => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return swap();
    if (sec) return undefined;
    setSec({ title, sub, n: Date.now() });
    secTimers.current = [setTimeout(swap, SEC_IN_MS), setTimeout(() => setSec(null), SEC_TOTAL_MS)];
    return undefined;
  };
  const secScreen = sec && createPortal(
    <div key={sec.n} className="re-sec" aria-live="polite">
      <div>
        <h1>{sec.title}</h1>
        {sec.sub && <span className="re-when"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 8v4l3 2" /></svg>{sec.sub}</span>}
      </div>
    </div>,
    document.body,
  );

  // Crossing between today's items and yesterday's (AM habits) plays a zigzag "going back in
  // time" warp; the item swaps at its peak and the dusk background fades in or out with it.
  const zz = useRef({ busy: false, raf: 0 });
  const inRef = useRef(null);
  const turbRef = useRef(null);
  const dispRef = useRef(null);
  useEffect(() => () => cancelAnimationFrame(zz.current.raf), []);
  // While true, yesterday's item is already on screen but still in today's look: entering
  // yesterday from another part (title screen first) holds the dusk until the zigzag's peak.
  const [holdDusk, setHoldDusk] = useState(false);
  const zigzag = (toYest, atPeak) => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || !inRef.current) return atPeak();
    if (zz.current.busy) return undefined;
    zz.current.busy = true;
    const dur = toYest ? 1300 : 780;
    const el = inRef.current;
    const t0 = performance.now();
    let swapped = false;
    const tick = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = Math.sin(Math.PI * p);
      if (!swapped && p >= 0.5) { swapped = true; atPeak(); }
      turbRef.current?.setAttribute('baseFrequency', `0 ${(0.022 + 0.014 * Math.sin(p * 4 * Math.PI)).toFixed(4)}`);
      dispRef.current?.setAttribute('scale', (110 * e).toFixed(1));
      if (p < 1) {
        el.style.filter = `url(#re-zz) blur(${(2.5 * e).toFixed(2)}px)`;
        el.style.transform = `skewX(${(4 * e * Math.sin(p * 10 * Math.PI)).toFixed(2)}deg)`;
        zz.current.raf = requestAnimationFrame(tick);
      } else {
        el.style.filter = '';
        el.style.transform = '';
        zz.current.busy = false;
      }
    };
    zz.current.raf = requestAnimationFrame(tick);
    return undefined;
  };
  const move = (next, { back = false } = {}) => {
    const to = list[next];
    const cross = !!to?._day !== !!current?._day;
    if (!back && to && current && sectionOf(to) !== sectionOf(current)) {
      // Into yesterday's part: title screen, then the zigzag brings in the dusk
      if (cross && to._day) {
        return fadeThrough(sectionOf(to), `Yesterday · ${dayLabel(to._day)}`, () => {
          setHoldDusk(true);
          setIndex(next);
          secTimers.current.push(setTimeout(() => (zz.current.busy ? setHoldDusk(false) : zigzag(true, () => setHoldDusk(false))), SEC_TOTAL_MS - SEC_IN_MS));
        });
      }
      return fadeThrough(sectionOf(to), to._day ? `Yesterday · ${dayLabel(to._day)}` : null, () => setIndex(next));
    }
    if (!cross) return setIndex(next);
    return zigzag(!!to?._day, () => setIndex(next));
  };

  // Reaching the end with earlier items left blank (often on purpose: too early to say) asks
  // "Finished?" on a full-screen title instead of looping back to the first blank one.
  const [skipAsk, setSkipAsk] = useState(null);   // the items left blank, while the question is up
  const blanksBefore = (skipId) => list.filter((s) => s.id !== skipId && !isLogged(s));
  const askIfSkipped = (skipId) => {
    const blanks = blanksBefore(skipId);
    if (!blanks.length) return false;
    setSkipAsk(blanks);
    return true;
  };
  const answerSkipAsk = (finished) => {
    const blanks = skipAsk;
    setSkipAsk(null);
    if (finished) return finish();
    return move(list.findIndex((s) => s.id === blanks[0].id));
  };

  const skipScreen = skipAsk && createPortal(
    <div className="re-sec re-ask" role="dialog" aria-label="Finished?">
      <div>
        <h1>Finished?</h1>
        <p>You skipped {skipAsk.length === 1 ? 'one' : skipAsk.length}: {skipAsk.map((s) => s.name).join(', ')}</p>
        <div className="re-done-actions">
          <button className="u-btn primary big wide" onClick={() => answerSkipAsk(true)}>Yes, I&apos;m done</button>
          <button className="u-btn ghost wide" onClick={() => answerSkipAsk(false)}>Go back to {skipAsk.length === 1 ? 'it' : 'them'}</button>
        </div>
      </div>
    </div>,
    document.body,
  );

  const advanceFrom = (item) => {
    const next = nextUnlogged(index, item.id);
    if (next === -1) finish();
    else if (next <= index) { if (!askIfSkipped(item.id)) finish(); }
    else move(next);
  };

  // A factor: 0 is "No", any other number is "Yes, this many". Tapping the chosen answer again clears it.
  const answerFactor = (count) => {
    const item = current;
    const day = item._day || dateKey;
    const key = factorKey(day, item.id);
    const prev = inputEntries[key];
    const same = count === 0 ? isNo(prev) : countOf(prev) === count;
    const wasAnswered = isAnswered(prev);
    setInputEntries((all) => {
      const next = { ...all };
      if (same) delete next[key];
      else next[key] = count === 0 ? noEntry(day, item.id) : yesEntry(day, item.id, count, all[key]);
      return next;
    });
    if (same || wasAnswered) return; // clearing or editing an earlier answer: stay put
    if (count > 5) return;           // "More": stay for the stepper
    advanceFrom(item);
  };

  const rate = (severity) => {
    if (!current) return;
    if (current._factor) return answerFactor(severity === NA_SEVERITY ? 0 : severity);
    const key = entryKey(current, period);
    // Tapping the selected value again clears it
    if (entries[key]?.severity === severity) {
      setEntries((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      return;
    }
    const wasLogged = isLogged(current);
    quickLog(current.id, severity, period);
    if (wasLogged) return; // editing an earlier answer: stay put
    advanceFrom(current);
  };

  const step = (dir) => {
    if (dir > 0 && index === list.length - 1 && askIfSkipped()) return undefined;
    return move((index + dir + list.length) % list.length, { back: dir < 0 });
  };
  const skipToUnlogged = () => {
    const next = nextUnlogged(index);
    if (next === -1) finish();
    else move(next);
  };

  const startOver = () => {
    setEntries((prev) => {
      const next = { ...prev };
      list.forEach((s) => { if (!s._factor) delete next[entryKey(s, period)]; });
      return next;
    });
    if (list.some((s) => s._factor)) {
      setInputEntries((prev) => {
        const next = { ...prev };
        list.forEach((f) => { if (f._factor) delete next[factorKey(f._day || dateKey, f.id)]; });
        return next;
      });
    }
    setIndex(0);
    setDone(false);
  };

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (done || sec || skipAsk) return;
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if (/^[0-5]$/.test(e.key)) rate(parseInt(e.key, 10));
      else if (e.key === 'n' || e.key === 'N') rate(NA_SEVERITY);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Most recent earlier rating for this symptom + period, to hint the likely answer
  const lastSeverity = useMemo(
    () => (current && !current._factor ? getLastSeverity(entries, current.id, period, selectedDate) : null),
    [current?.id, period, dateKey, entries]
  );

  const periodSeg = timePeriods.length > 1 && (
    <div className="u-seg re-seg">
      {timePeriods.map((p) => (
        <button key={p.id} className={p.id === period ? 'on' : ''} onClick={() => switchPeriod(p.id)}>{p.label}</button>
      ))}
    </div>
  );
  // Phone: "‹ Home" nav bar (NavBar); desktop keeps its title + close
  const header = onHome ? (
    <NavBar className="re-bar" back={onHome} backLabel={backLabel} title="Check-in">{periodSeg}</NavBar>
  ) : (
    <div className="u-bar re-bar ui-drag" {...dragDismiss}>
      <h2>Rapid entry</h2>
      {periodSeg}
      <CloseButton label="Close rapid entry" onClick={onClose} />
    </div>
  );

  if (askDays?.length) {
    return (
      <>
      {secScreen}{skipScreen}{flareCard}
      <SimpleProtocol
        key={askDays[0]}
        ask
        review={period === factorPeriod && askDays[0] === dateKey}
        stackItems={stackItems}
        setStackItems={setStackItems}
        stackEntries={stackEntries}
        setStackEntries={setStackEntries}
        selectedDate={new Date(`${askDays[0]}T12:00:00`)}
        instant
        onClose={endAsk}
      />
      </>
    );
  }

  if (done || !current) {
    return (
      <>
      {secScreen}{skipScreen}{flareCard}
      <div className="u-screen re" ref={rootRef}>
        <div className="re-in">
          {header}
          <div className="re-done">
            <h1>{periodLabel ? `${periodLabel} check-in finished` : 'Check-in finished'}</h1>
            <div className="re-done-actions">
              {/* Home itself, not just closing: opened from Edit symptoms, closing would land back on the list */}
              <button className="u-btn primary big wide" onClick={back(onHome || onClose)}>Go home</button>
              <button className="u-btn ghost wide" onClick={startOver}>Start over</button>
            </div>
          </div>
          {foot && <div className="re-pad">{foot}</div>}
        </div>
      </div>
      </>
    );
  }

  const currentSeverity = current._factor ? undefined : entries[entryKey(current, period)]?.severity;
  const currentFactor = current._factor ? factorEntry(current) : undefined;
  const factorCount = countOf(currentFactor);
  const loggedCount = list.filter(isLogged).length;

  const yest = !!current._day && !holdDusk;
  const yestLabel = yest && new Date(`${current._day}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

  return (
    <>
    {secScreen}{skipScreen}{flareCard}
    <div className={`u-screen re${yest ? ' yest' : ''}`} ref={rootRef}>
      <div className="re-yb" aria-hidden="true" />
      <svg className="re-zz" width="0" height="0" aria-hidden="true">
        <filter id="re-zz" x="-20%" y="-5%" width="140%" height="110%" colorInterpolationFilters="sRGB">
          <feTurbulence ref={turbRef} type="turbulence" baseFrequency="0 0.022" numOctaves="1" seed="7" result="n" />
          <feColorMatrix in="n" type="matrix" values="1 0 0 0 0  0 0 0 0 0.5  0 0 0 0 0  0 0 0 0 1" result="m" />
          <feDisplacementMap ref={dispRef} in="SourceGraphic" in2="m" scale="0" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <div className="re-in" ref={inRef}>
        {header}

        <div className="re-progress">
          <div className="re-count"><span>{onHome ? periodLabel : <>{formatDate(selectedDate)}{periodLabel && ` · ${periodLabel}`}</>}</span><span><b>{loggedCount}</b> of {list.length} logged</span></div>
          <div className="re-ticks">
            {list.map((s) => {
              if (s._factor) {
                const fe = factorEntry(s);
                return <i key={`f-${s.id}`} className={s.id === current.id ? 'cur' : isYes(fe) ? 'done' : isNo(fe) ? 'na' : ''} />;
              }
              const entry = entries[entryKey(s, period)];
              return <i key={s.id} className={s.id === current.id ? 'cur' : entry ? (entry.severity === NA_SEVERITY ? 'na' : 'done') : ''} />;
            })}
          </div>
        </div>

        {onHome && <GuideTip id="checkin" className="re-tip">Tap a number for right now: 0 is none, 5 is the most. It moves on by itself.</GuideTip>}

        <div className="re-symptom">
          {yest && <span className="re-when"><svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 8v4l3 2" /></svg>Yesterday · {yestLabel}</span>}
          {current._factor && <span className="re-kind factor">{current._day ? 'How much?' : 'Today · how much?'}</span>}
          {!current._factor && isWellbeing(current) && <span className="re-kind">Wellbeing · 0 absent, 5 excellent</span>}
          <h1>{current.name}</h1>
          <p>{subtext(current.description)}</p>
        </div>

        <div className="re-pad">
          <div className="re-nav">
            <div className="re-grp">
              <button aria-label="Previous symptom" onClick={() => step(-1)}><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6" /></svg></button>
              <button aria-label="Next symptom" onClick={() => step(1)}><svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6" /></svg></button>
            </div>
            <div className="re-grp">
              <button aria-label="Next unlogged symptom" onClick={skipToUnlogged}><svg viewBox="0 0 24 24"><polyline points="13 17 18 12 13 7" /><polyline points="6 17 11 12 6 7" /></svg></button>
              {onNote && <button aria-label="Day's note" onClick={() => { primeKeyboard(); onNote(); }}><svg className="duo" viewBox="0 0 24 24">{solar.duoNote}</svg></button>}
            </div>
          </div>
          {current._factor ? (
          <div className="re-scores" role="group" aria-label="How much">
            {/* Habits are a 0-5 estimate of how much Nate followed it, not a count: 1-5 in a row,
                a wide "Didn't do it" for 0. Old answers above 5 light up 5. */}
            <div className="re-keys re-h5">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  className={`re-key ${(n === 5 ? factorCount >= 5 : factorCount === n) ? 'on' : ''}`}
                  style={{ '--c': '#a78bfa' }}
                  onClick={() => answerFactor(n)}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="re-ends"><span>a little</span><span>fully, a lot</span></div>
            <button className={`re-key na ${isNo(currentFactor) ? 'on' : ''}`} onClick={() => answerFactor(0)}><b className="re-didnt">Didn&apos;t do it</b></button>
          </div>
          ) : (
          <div className="re-scores" role="group" aria-label="Score">
          <div className="re-keys">
            {[0, 1, 2, 3, 4, 5].map((severity) => (
              <button
                key={severity}
                className={`re-key ${currentSeverity === severity ? 'on' : lastSeverity === severity && currentSeverity === undefined ? 'last' : ''}`}
                style={{ '--c': severityColors[colorIndex(current, severity)] }}
                title={isWellbeing(current) ? WELLBEING_LABELS[severity] : undefined}
                onClick={() => rate(severity)}
              >
                {severity}
              </button>
            ))}
          </div>
          <button className={`re-key na ${currentSeverity === NA_SEVERITY ? 'on' : ''}`} aria-label="Not applicable right now" onClick={() => rate(NA_SEVERITY)}>
            <b>N/A</b><small>Not applicable right now</small>
          </button>
          </div>
          )}
          {foot}
        </div>
      </div>
    </div>
    </>
  );
}
