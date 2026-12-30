// Pills: what's due today, a name, its dose and a big check.
//
// Drag a row left or right to set the dose (10% to 200% of the usual dose, in steps that suit its
// size); letting go marks it taken. The dose shows big on the row and in the top bar, where the
// finger can't hide it. Past either end of the range is an "other dose" zone: letting go there
// asks for a typed amount. The slider clicks into the usual dose and a couple of round doses
// (snapPoints). Tapping a row opens the same control as a big dial: the dose set there is saved
// only by its Take button. The check on the right takes it or not.
//
// The + bottom right logs something off the daily list: it opens on the supplements most often
// taken or switched on and off (no keyboard until the search field is tapped); typing a name that
// isn't there offers it as new, saved as a hidden supplement so it never lands on the daily list.
// Tapping one opens its dial, and nothing is logged until the dial's Take (it used to log on the
// tap, so the dial's "Taken" button then untook it). Anything logged off the list shows under
// "Added today".
//
// It writes the record protocolCheckAll writes ({ date, itemId, dose, taken }), so sync, backup,
// tombstones and the supplement graphs are unaffected.

import { useEffect, useMemo, useRef, useState } from 'react';
import { getDateKey, haptic, formatDate, createHistoryEntry, isAutoTaken } from '../utils/helpers';
import { makeId } from '../utils/listHelpers';
import { usualDoses, adHocChoices, doseAt, dosePos, doseRange, snapPoints, fmtDose } from '../utils/doseSlider';
import { primeKeyboard } from '../utils/primeKeyboard';
import { UNITS } from '../utils/units';
import './simpleProtocol.css';
import { CloseButton, useRiseIn, useDragDismiss } from './overlay';
import DayBar from './DayBar';
import NavBar from './NavBar';
import { protocolDayStatus } from '../utils/dayStatus';
import { pillsFor, askGroups } from '../utils/checkinPills';
import { groupByTime } from '../utils/timeOfDay';
import { GuideTip } from './Guide';
import { doseNews } from '../protocolPlan/doseSteps';

const Check = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>;
const Repeat = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5M3.5 3.5v5h5M12 7.5V12l3 2" /></svg>;
const Plus = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
const pct = (x) => `${(x * 100).toFixed(1)}%`;
// "today", "yesterday", "5 days ago", "3 weeks ago" for the last time something was taken
const ago = (dateKey) => {
  const days = Math.round((new Date(new Date().toDateString()) - new Date(`${dateKey}T00:00:00`)) / 86400000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
};

export default function SimpleProtocol({
  stackItems,
  setStackItems,
  stackEntries,
  setStackEntries,
  selectedDate,
  onSelectDate,   // (date): the day arrows move the day being checked off
  onFullDetail,   // the switch: the Advanced protocol list
  onHome,
  backLabel = 'Home',
  onAdd,          // empty list: add the first supplement (AddFlow)
  onMatchYesterday, // the Match button beside +: check off what was taken the day before, at the same doses
  instant,        // opened by the switch: no rise-in, it just appears
  startAdding,    // open straight on the + sheet (Home's Add > Ad hoc supplement)
  ask,            // the check-in's last step: only what was unchecked when it opened, then Done (onClose)
  review,         // with ask: the day's last check-in, whose Done marks copied rows as looked over
  onClose,
}) {
  const rootRef = useRef(null);
  useRiseIn(rootRef, instant);
  const dragDismiss = useDragDismiss(rootRef, onHome || onClose, onHome ? 'x' : 'y');

  const [drag, setDrag] = useState(null);       // { id, dose, over } while a finger drags a dose
  const [dialId, setDialIdRaw] = useState(null);   // the row opened as a dial
  const [dialDose, setDialDose] = useState(null);  // the dose set on the dial, saved only by Take
  const setDialId = (id) => { setDialIdRaw(id); setDialDose(null); };
  const [other, setOther] = useState(null);     // { id } or { name } (a new one): typing a dose
  const [typed, setTyped] = useState('');
  const [newUnit, setNewUnit] = useState('mg');
  const [adding, setAdding] = useState(!!startAdding);  // the + sheet
  const [q, setQ] = useState('');
  const dragRef = useRef(null);
  const swallowClick = useRef(false);
  const sheetListRef = useRef(null);
  // The + sheet's list runs most recent at the top: open it there
  useEffect(() => {
    const el = sheetListRef.current;
    if (el) el.scrollTop = 0;
  }, [adding, q]);

  const dateKey = getDateKey(selectedDate);
  const keyFor = (id) => `${dateKey}-${id}`;
  const entryOf = (id) => stackEntries[keyFor(id)];
  const items = stackItems || [];
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const { due: dueAll, extra } = pillsFor(items, stackEntries, selectedDate);
  // Asked at the end of a check-in: the whole Pills list for the day, split into what's still unchecked and
  // what's already marked taken (by hand, copied from yesterday, added today). Frozen when it opens, so
  // rows stay put as they are checked.
  const [groups] = useState(() => (ask ? askGroups(items, stackEntries, selectedDate) : null));
  const due = groups ? groups.untaken.map((i) => byId.get(i.id) || i) : dueAll;
  const reviewRows = groups ? groups.taken.map((i) => byId.get(i.id) || i) : [];
  // Done in the day's last check-in: what was copied for him and left checked counts as looked over
  const finishAsk = () => {
    if (review && groups?.taken.length) {
      setStackEntries((prev) => {
        const next = { ...prev };
        groups.taken.forEach(({ id }) => { const k = keyFor(id); if (isAutoTaken(next[k])) next[k] = { ...next[k], checked: Date.now() }; });
        return next;
      });
    }
    onClose();
  };
  const dueIds = new Set(dueAll.map((i) => i.id));
  const taken = dueAll.filter((i) => entryOf(i.id)).length;
  const logged = useMemo(() => usualDoses(items, stackEntries), [items, stackEntries]);
  // The daily list keeps its set dose; anything else uses the median of what was logged
  const usualOf = (item) => (dueIds.has(item.id) && parseFloat(item.defaultDose) > 0 ? parseFloat(item.defaultDose) : logged[item.id]?.usual || 1);
  const doseOf = (item) => { const e = entryOf(item.id); return e && parseFloat(e.dose) > 0 ? parseFloat(e.dose) : usualOf(item); };

  const take = (id, dose) => {
    setStackEntries((prev) => ({ ...prev, [keyFor(id)]: { date: dateKey, itemId: id, dose, taken: true, at: Date.now() } }));
  };
  const toggle = (item) => {
    const key = keyFor(item.id);
    setStackEntries((prev) => {
      if (prev[key]) { const next = { ...prev }; delete next[key]; return next; }
      return { ...prev, [key]: { date: dateKey, itemId: item.id, dose: usualOf(item), taken: true, at: Date.now() } };
    });
    haptic('light');
  };

  // Take all in one time-of-day group: each untaken row at its usual dose, stamped as taken by hand
  const takeAll = (rows) => {
    const at = Date.now();
    setStackEntries((prev) => {
      const next = { ...prev };
      rows.forEach((item) => { const k = keyFor(item.id); if (!next[k]) next[k] = { date: dateKey, itemId: item.id, dose: usualOf(item), taken: true, at }; });
      return next;
    });
    haptic('light');
  };

  const closeTop = () => {
    if (other) setOther(null);
    else if (dialId) setDialId(null);
    else if (adding) { setAdding(false); setQ(''); }
    else onClose();
  };
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') closeTop(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const askOther = (target) => { primeKeyboard(); setTyped(''); setOther(target); };

  // Pointer handlers that turn a sideways drag into a dose. A tap stays a tap; a vertical move
  // is left to the list's scrolling.
  const dragProps = (item, { start, onDose, live = false }) => ({
    onPointerDown: (e) => {
      if (e.button > 0) return;
      swallowClick.current = false;
      const r = e.currentTarget.getBoundingClientRect();
      dragRef.current = { item, usual: usualOf(item), start, x: e.clientX, y: e.clientY, w: r.width, moved: live, dead: false, dose: start, over: null };
      if (live) { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not supported */ } }
    },
    onPointerMove: (e) => {
      const d = dragRef.current;
      if (!d || d.dead) return;
      if (!d.moved) {
        const dx = e.clientX - d.x, dy = e.clientY - d.y;
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { d.dead = true; return; }
        if (Math.abs(dx) < 8) return;
        d.moved = true; d.x = e.clientX;
        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* not supported */ }
        setDrag({ id: item.id, dose: d.start, over: null });
        return;
      }
      const { min, max } = doseRange(d.usual, item.unit);
      // The whole range spans 60% of the row, so both ends (and past them) are in thumb reach
      const res = doseAt(d.usual, d.start + ((e.clientX - d.x) / (d.w * 0.6)) * (max - min), item.unit);
      const { dose, snap } = res;
      let { over } = res;
      // At an end with the finger near the screen edge counts as past it too
      const edge = 44, vw = window.innerWidth || 0;
      if (!over && dose >= max && e.clientX > vw - edge) over = 'hi';
      if (!over && dose <= min && e.clientX < edge) over = 'lo';
      if (dose !== d.dose || over !== d.over) {
        // Landing on the usual dose or a round one clicks harder
        if (dose !== d.dose || (over && !d.over)) haptic(snap && dose !== d.dose ? 'medium' : 'light');
        d.dose = dose; d.over = over;
        setDrag({ id: item.id, dose, over });
      }
    },
    onPointerUp: () => {
      const d = dragRef.current;
      dragRef.current = null;
      if (!d || !d.moved) return;
      swallowClick.current = true;
      setDrag(null);
      if (d.over) askOther({ id: item.id, then: onDose });
      else if (d.dose !== d.start || !live) onDose(d.dose);
    },
    onPointerCancel: () => { dragRef.current = null; setDrag(null); },
  });
  const tapProps = (fn) => ({ onClick: () => { if (swallowClick.current) { swallowClick.current = false; return; } fn(); } });

  // ---- the + sheet ----
  // Unsearched it lists what's off today's list; a search also finds today's own rows not yet
  // taken, so a listed supplement typed by name is logged on its row, never added again as new.
  const shownIds = q.trim()
    ? new Set(items.filter((i) => entryOf(i.id)).map((i) => i.id))
    : new Set([...dueIds, ...extra.map((i) => i.id)]);
  const choices = adding ? adHocChoices(items, { usual: logged, excludeIds: shownIds, query: q, limit: q.trim() ? 7 : Infinity }) : [];
  const typedName = q.trim();
  const exists = typedName && items.some((i) => i.name.toLowerCase() === typedName.toLowerCase());
  const closeAdd = () => { setAdding(false); setQ(''); };
  const addLogged = (item, dose) => { take(item.id, dose); closeAdd(); };
  const addNew = () => { setNewUnit('mg'); askOther({ name: typedName.replace(/^./, (c) => c.toUpperCase()) }); };

  const saveOther = () => {
    const dose = parseFloat(typed);
    if (!(dose > 0)) return;
    if (other.name) {
      const order = Math.max(-1, ...items.map((i) => i.order || 0)) + 1;
      // Hidden from the start: an ad hoc supplement is logged on the day, never due
      const item = {
        id: makeId(other.name), name: other.name, unit: newUnit, defaultDose: dose, description: '',
        schedule: { type: 'daily', startDate: dateKey }, active: false, order,
      };
      item.history = [createHistoryEntry(item)];
      setStackItems((prev) => [...prev, item]);
      take(item.id, dose);
      closeAdd();
    } else if (other.then) {
      other.then(dose);
    } else {
      take(other.id, dose);
    }
    setOther(null);
    haptic('light');
  };

  // ---- what's on screen ----
  const dragItem = drag ? byId.get(drag.id) : null;
  const dialItem = dialId ? byId.get(dialId) : null;
  const otherItem = other?.id ? byId.get(other.id) : null;

  const row = (item) => {
    const on = !!entryOf(item.id);
    const live = drag?.id === item.id;
    const v = live ? drag.dose : doseOf(item);
    const changed = v !== usualOf(item);
    // A planned dose change in the last few days: say what it was
    const news = !live && !changed ? doseNews(item, dateKey) : null;
    return (
      <div key={item.id} className={`u-row sck-row${on ? ' on' : ''}${live ? ' act' : ''}${live && drag.over ? ' ovr' : ''}`}>
        {live && <i className="sck-fill" style={{ width: drag.over ? '100%' : pct(dosePos(usualOf(item), v, item.unit)) }} />}
        <button
          type="button"
          className="sck-bd"
          aria-label={`${item.name}, ${fmtDose(v, item.unit)} ${item.unit || ''}. Drag sideways to change the dose, tap for the dial`}
          {...dragProps(item, { start: doseOf(item), onDose: (dose) => take(item.id, dose) })}
          {...tapProps(() => setDialId(item.id))}
        >
          <span className="u-t sck-tx">
            <b>{item.name}</b>
            <small className={live ? (drag.over ? 'big o' : 'big') : changed ? 'ch' : ''}>
              {live && drag.over ? 'Other dose…' : `${fmtDose(v, item.unit)} ${item.unit || ''}`}
              {news && <em className="sck-news">{news.up ? '↑' : '↓'} was {fmtDose(news.was, item.unit)}</em>}
            </small>
          </span>
        </button>
        <button type="button" className="sck-ck" aria-label={on ? `Untake ${item.name}` : `Take ${item.name}`} aria-pressed={on} onClick={() => toggle(item)}><i className="u-check"><Check /></i></button>
      </div>
    );
  };

  const hud = drag && dragItem && (
    <div className={`sck-hud${drag.over ? ' ovr' : ''}`} aria-live="polite">
      {drag.over ? <b>Choose a different dose</b> : <b>{fmtDose(drag.dose, dragItem.unit)}<small>{dragItem.unit}</small></b>}
    </div>
  );

  let dial = null;
  if (dialItem) {
    const usual = usualOf(dialItem);
    const live = drag?.id === dialItem.id;
    const saved = doseOf(dialItem);
    const set = dialDose ?? saved;
    const v = live ? drag.dose : set;
    const over = live && drag.over;
    const on = !!entryOf(dialItem.id);
    // Taken at this dose already: the button untakes it. Otherwise it takes (or re-saves) the dial's dose.
    const done = on && set === saved;
    const { step, min, max } = doseRange(usual, dialItem.unit);
    const snaps = snapPoints(usual, dialItem.unit);
    const n = Math.round((max - min) / step), every = Math.max(1, Math.round(n / 40));
    const ticks = [];
    for (let k = 0; k <= n; k += every) {
      const tv = min + k * step;
      ticks.push(<i key={k} className={Math.abs(tv - usual) < step / 2 ? 'm' : snaps.some((p) => Math.abs(tv - p) < step / 2) ? 'mj' : ''} style={{ left: pct(k / n) }} />);
    }
    dial = (
      <>
        <button type="button" className="u-scrim sck-scrim" aria-label="Close" onClick={() => setDialId(null)} />
        <div className="u-sheet sck-dial" role="dialog" aria-label={dialItem.name}>
          <div className="sck-dh"><span>{dialItem.name}</span><CloseButton onClick={() => setDialId(null)} delay={0} /></div>
          <button
            type="button"
            className={`sck-pad${over ? ' ovr' : ''}`}
            aria-label="Drag left or right to set the dose"
            {...dragProps(dialItem, { start: set, onDose: (dose) => setDialDose(dose), live: true })}
          >
            <span className="sck-big">{over ? 'Other dose' : <>{fmtDose(v, dialItem.unit)}<small>{dialItem.unit}</small></>}</span>
            <span className="sck-pc">{over ? 'Choose a different dose' : `Usual ${fmtDose(usual, dialItem.unit)} ${dialItem.unit || ''}`}</span>
            <span className="sck-rl">{ticks}<b style={{ left: over ? (drag.over === 'hi' ? '100%' : '0%') : pct(dosePos(usual, v, dialItem.unit)) }} /></span>
            <span className="sck-ends"><span>{fmtDose(min, dialItem.unit)}</span><span>{fmtDose(max, dialItem.unit)} {dialItem.unit}</span></span>
          </button>
          <button
            type="button"
            className={`u-btn wide sck-take${done ? ' ok' : ''}`}
            onClick={() => {
              if (done) { toggle(dialItem); return; }
              take(dialItem.id, set);
              haptic('light');
              setDialId(null);
            }}
          ><Check />{done ? 'Taken' : 'Take'}</button>
        </div>
      </>
    );
  }

  return (
    <div className="u-screen sck" ref={rootRef}>
      <div className="sck-in">
        {hud || (onHome && !ask ? (
          <NavBar back={onHome} backLabel={backLabel} title="Pills">
            {due.length > 0 && <span className="sck-count">{taken} of {due.length} taken</span>}
          </NavBar>
        ) : (
          <div className="u-bar ui-drag" {...dragDismiss}>
            <h2>{ask ? 'Did you take these?' : 'Pills'}</h2>
            <span>{ask ? formatDate(selectedDate) : onHome ? (due.length > 0 && `${taken} of ${due.length} taken`) : <>{formatDate(selectedDate)}{due.length > 0 && ` · ${taken} of ${due.length}`}</>}</span>
            {!onHome && <CloseButton label={ask ? 'Done' : 'Close checklist'} onClick={ask ? finishAsk : onClose} />}
          </div>
        ))}

        {!ask && due.length > 0 && <GuideTip id="pills">Tap the circle when you take one. Drag a row sideways to change today&apos;s dose, or tap it for a dial.</GuideTip>}
        <div className="u-list sck-list">
          {ask && due.length > 0 && <span className="u-sec">Not taken yet</span>}
          {due.length === 0 && extra.length === 0 && reviewRows.length === 0 ? (
            !items.some((i) => i.active !== false) && onAdd && !ask ? (
              <div className="u-empty sck-first">
                <p>Nothing on your list yet. Add what you take each day and it shows up here to tick off.</p>
                <button type="button" className="u-btn primary" onClick={onAdd}>Add a supplement</button>
              </div>
            ) : <p className="u-empty">Nothing scheduled this day.</p>
          ) : ask ? due.map(row) : groupByTime(due).map((sec) => [
            // Grouped by time of day like Edit supplements; with no times set it stays one plain list
            sec.label && (
              <span key={`t-${sec.id}`} className="u-sec">
                {sec.label}
                {sec.items.some((i) => !entryOf(i.id)) && <button type="button" onClick={() => takeAll(sec.items)}>Take all</button>}
              </span>
            ),
            ...sec.items.map(row),
          ])}
          {reviewRows.length > 0 && <span className="u-sec">Marked as taken · review</span>}
          {reviewRows.map(row)}
          {!ask && extra.length > 0 && <span className="u-sec">Added today</span>}
          {!ask && extra.map(row)}
        </div>

        {ask ? (
          <div className="sck-foot ask">
            <button type="button" className="u-btn" onClick={finishAsk}>Done</button>
          </div>
        ) : onHome ? (
          <div className="sck-foot">
            <DayBar
              selectedDate={selectedDate}
              onSelect={onSelectDate}
              status={(d) => protocolDayStatus(stackItems, stackEntries, d)}
              onSwitch={onFullDetail}
              switchLabel="Edit supplements"
              switchKind="edit"
            />
          </div>
        ) : (
          <div className="sck-foot">
            <button type="button" className="u-btn quiet wide" onClick={onFullDetail}>Full detail →</button>
          </div>
        )}
      </div>

      {!ask && !dialItem && !adding && onMatchYesterday && <button type="button" className="u-fab quiet sck-fab sck-match" aria-label="Match yesterday" title="Match yesterday" onClick={onMatchYesterday}><Repeat /></button>}
      {!ask && !dialItem && !adding && <button type="button" className="u-fab sck-fab" aria-label="Add a supplement taken today" onClick={() => setAdding(true)}><Plus /></button>}

      {adding && (
        <div className="sck-sheet" role="dialog" aria-label="Add a supplement">
          {hud}
          <div className="u-list sck-list end top" ref={sheetListRef}>
            {choices.length === 0 && !typedName && <p className="u-empty">Nothing off your list yet. Type a name to add one.</p>}
            {choices.map((item) => {
              const live = drag?.id === item.id;
              const usual = usualOf(item);
              const v = live ? drag.dose : usual;
              return (
                <div key={item.id} className={`u-row sck-row res${live ? ' act' : ''}${live && drag.over ? ' ovr' : ''}`}>
                  {live && <i className="sck-fill" style={{ width: drag.over ? '100%' : pct(dosePos(usual, v, item.unit)) }} />}
                  <button
                    type="button"
                    className="sck-bd"
                    {...dragProps(item, { start: usual, onDose: (dose) => addLogged(item, dose) })}
                    {...tapProps(() => { closeAdd(); setDialId(item.id); })}
                  >
                    <span className="u-t sck-tx">
                      <b>{item.name}</b>
                      <small className={live ? (drag.over ? 'big o' : 'big') : ''}>{live && drag.over ? 'Other dose…' : `${fmtDose(v, item.unit)} ${item.unit || ''}${!live && logged[item.id]?.last ? `  ·  ${ago(logged[item.id].last)}` : ''}`}</small>
                    </span>
                    <span className="sck-plus"><Plus /></span>
                  </button>
                </div>
              );
            })}
            {typedName && !exists && (
              <div className="u-row sck-row res new">
                <button type="button" className="sck-bd" onClick={addNew}>
                  <span className="u-t sck-tx"><b>{typedName}</b><small>New</small></span>
                  <span className="sck-plus"><Plus /></span>
                </button>
              </div>
            )}
          </div>
          <div className="sck-sf-row">
            <label className="u-input sck-sf">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4-4" /></svg>
              <input type="search" value={q} placeholder="Search or add new" aria-label="Search or add a supplement" autoComplete="off" autoCapitalize="words" onChange={(e) => setQ(e.target.value)} />
            </label>
            <button type="button" className="u-btn link" onClick={closeAdd}>Cancel</button>
          </div>
        </div>
      )}

      {dial}

      {other && (
        <>
          <button type="button" className="u-scrim sck-scrim top" aria-label="Close" onClick={() => setOther(null)} />
          <form className="u-sheet sck-dial top" role="dialog" aria-label="Type a dose" onSubmit={(e) => { e.preventDefault(); saveOther(); }}>
            <div className="sck-dh"><span>{other.name || otherItem?.name}</span><CloseButton onClick={() => setOther(null)} delay={0} /></div>
            <label className="sck-oth">
              <input type="text" inputMode="decimal" enterKeyHint="done" value={typed} placeholder="0" aria-label="Dose" autoFocus onChange={(e) => setTyped(e.target.value.replace(/[^0-9.]/g, ''))} />
              <span>{other.name ? newUnit : otherItem?.unit}</span>
            </label>
            {other.name && (
              <div className="u-chips sck-units">{UNITS.map((u) => <button key={u} type="button" className={`u-chip${u === newUnit ? ' on' : ''}`} onClick={() => setNewUnit(u)}>{u}</button>)}</div>
            )}
            <button type="submit" className="u-btn wide ok sck-take" disabled={!(parseFloat(typed) > 0)}><Check />Take</button>
          </form>
        </>
      )}
    </div>
  );
}
