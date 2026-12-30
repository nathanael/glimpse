import { Fragment, useState, useEffect, useLayoutEffect, useMemo, useCallback, useRef } from 'react';
import HiddenSearchResults, { findHiddenMatches } from './HiddenSearchResults';
import { createPortal } from 'react-dom';
import './listUi.css';
import { NA_SEVERITY } from '../utils/constants';
import { getDateKey, haptic } from '../utils/helpers';
import { isTyping, DraftInput, useReorderDrag, ChangeLog } from './listParts';
import SwipeRow, { swipeIcons, groupPos } from './SwipeRow';
import { isApplicable, getStripDateKeys, getSeverityStrip, getLastSeverity, stepIndex, nextIndexBelow, reorder, makeId } from '../utils/listHelpers';
import { suggestGroup, groupNames, groupSymptoms, availableGroups, nextGroupOrder, groupColor } from '../utils/symptomGroups';
import { suggestGrouping, flareThresholds, flaringBadge } from '../utils/flareGroups';
import {
  createSymptomHistoryEntry,
  applySymptomPatch,
  reconstructSymptomStateAtEntry,
  formatSymptomChange,
} from '../utils/symptomHistory';
import { SEVERITIES, SEV_BG, SEV_FG, STRIP_COLOR } from './severityStyle';
import { isWellbeing, colorIndex, WELLBEING } from '../utils/wellbeing';
import { flarePrompt, flareAnswered, flareNoteLine } from '../utils/flareCheck';
import FlareCheck from './FlareCheck';
import { subtext } from '../utils/itemNotes';

const SYMPTOMS_COLOR = '#fb7185';
const WELLBEING_COLOR = '#2dd4bf';


// Per-device view preferences (how the list is grouped, which groups are folded)
const GROUP_BY_KEY = 'symptomGroupBy';
const COLLAPSED_KEY = 'symptomGroupsCollapsed';
const readPref = (key, fallback) => {
  try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); } catch { return fallback; }
};
const writePref = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* private mode */ } };
const NEW_GROUP = '__new__';

export default function SymptomRows({
  symptoms,
  setSymptoms,
  activeSymptoms,
  entries,
  setEntries,
  selectedDate,
  timePeriods: allPeriods,
  pinnedSymptoms,
  quickLog,
  setLastAction,
  symptomSearch,
  setSymptomSearch,
  onOpenGraph,
  onEditNote,
  onClearDay,
  onDeleteSymptom,
  onRemoveSymptom,   // (symptom) => Remove: history kept; nothing logged yet = deleted, with Undo
  allSymptoms,
  onRestoreDeleted,
  editing,
  setEditing,
  keyboardEnabled,
  isDesktop,
  barSlot,
  onEditItem,         // mobile: a row's swipe Edit opens the item's full-screen page
  dayNote,            // the viewed day's note text: the flare question is asked once per day
  dailyNotes,         // every day's note: the flare answers the pattern is learned from
  onFlareAnswer,      // (line) => void: the answer, added to that day's note
  view = 'all',       // 'symptoms' | 'wellbeing' | 'all': which list this screen shows
  onView,             // mobile: (view) => void, the Symptoms | Wellbeing tabs
  period,             // mobile, AM/PM mode: 'all' (names only, the default) or the one period shown (All | AM | PM beside +)
}) {
  // Phone "All": every symptom as a plain list to manage, no scores; a tap opens its Edit page
  const showAll = !isDesktop && !editing && period === 'all' && allPeriods.length > 1;
  // Phone list outside Edit shows only the chosen period: one column, and only the rows tracked in it
  const timePeriods = useMemo(() => {
    if (isDesktop || editing || !period || allPeriods.length < 2) return allPeriods;
    const one = allPeriods.filter((p) => p.id === period);
    return one.length ? one : allPeriods;
  }, [allPeriods, isDesktop, editing, period]);
  const onlyPeriod = timePeriods.length === 1 && allPeriods.length > 1 ? timePeriods[0] : null;
  const dateKey = getDateKey(selectedDate);
  const rootRef = useRef(null);
  const thumbAnchor = useRef(null);
  const defaultPeriod = () =>
    timePeriods.length === 1 ? timePeriods[0].id : (new Date().getHours() < 12 ? 'morning' : 'evening');

  const [focus, setFocus] = useState(() => ({ id: null, period: defaultPeriod() }));
  const [expandedId, setExpandedId] = useState(null);
  const [showHidden, setShowHidden] = useState(true);
  const [listHidden, setListHidden] = useState(false); // desktop list: the Hidden fold
  const [flareSkipped, setFlareSkipped] = useState(() => new Set()); // days the flare question was put off
  const [adding, setAdding] = useState(false);
  const [addingWellbeing, setAddingWellbeing] = useState(false);

  // Grouping: 'order' = the flat list, 'groups' = sections the person defined
  const [groupBy, setGroupByState] = useState(() => {
    const saved = readPref(GROUP_BY_KEY, 'order');
    return saved === 'groups' ? 'groups' : 'order';
  });
  const setGroupBy = (value) => { setGroupByState(value); writePref(GROUP_BY_KEY, value); };
  const [collapsed, setCollapsed] = useState(() => new Set(readPref(COLLAPSED_KEY, [])));
  const toggleCollapsed = (name) => setCollapsed((prev) => {
    const next = new Set(prev);
    if (next.has(name)) next.delete(name); else next.add(name);
    writePref(COLLAPSED_KEY, [...next]);
    return next;
  });
  const [draftGroups, setDraftGroups] = useState([]); // named in Edit but still empty, so not on any symptom yet
  const [namingFor, setNamingFor] = useState(null); // symptom id whose Group menu chose "New group…"
  const [addingGroup, setAddingGroup] = useState(false);
  const [suggestedIds, setSuggestedIds] = useState(() => new Set()); // grouped by suggestion this session
  // Outside Edit, grouping stays out of sight until the person has made a group: no switch, flat list.
  // Inside Edit the switch is always there, so Groups can be opened to start building them.
  const hasGroups = useMemo(() => symptoms.some((s) => s.active && s.group), [symptoms]) || draftGroups.length > 0;
  const grouped = hasGroups || editing;   // always grouped once there are groups: no Ordered | Grouped switch
  const [proposal, setProposal] = useState(null); // suggested grouping being previewed in Edit

  // What is on screen, in on-screen order. Rating, arrows and hover all walk this list.
  // Symptoms (in the person's groups when grouped), then wellbeing signals in a section of their own
  const inPeriod = (s) => !onlyPeriod || isApplicable(s, onlyPeriod.id);
  const symptomList = useMemo(() => (view === 'wellbeing' ? [] : activeSymptoms.filter((s) => !isWellbeing(s) && inPeriod(s))), [activeSymptoms, view, onlyPeriod]); // eslint-disable-line react-hooks/exhaustive-deps
  const wellbeingList = useMemo(() => (view === 'symptoms' ? [] : activeSymptoms.filter((s) => isWellbeing(s) && inPeriod(s))), [activeSymptoms, view, onlyPeriod]); // eslint-disable-line react-hooks/exhaustive-deps
  const sections = useMemo(() => {
    const out = grouped
      ? groupSymptoms(symptomList).map((sec) => ({ ...sec, key: sec.name ?? '', label: sec.name ?? 'Ungrouped', color: groupColor(sec.name), head: true }))
      : symptomList.length ? [{ name: undefined, rows: symptomList, key: '__symptoms', label: 'Symptoms', color: SYMPTOMS_COLOR, head: wellbeingList.length > 0 }] : [];
    if (wellbeingList.length) out.push({ name: undefined, wellbeing: true, rows: wellbeingList, key: '__wellbeing', label: 'Wellbeing', color: WELLBEING_COLOR, head: view === 'all' }); // on its own list it needs no header
    return out;
  }, [grouped, symptomList, wellbeingList]);
  const rows = useMemo(
    () => sections.flatMap((sec) => (isDesktop && sec.head && collapsed.has(sec.key)) ? [] : sec.rows),
    [sections, collapsed, isDesktop]
  );
  // A group of the person's own gets a "flaring" badge when most of it is above its normal on the day viewed
  const thresholds = useMemo(
    () => (grouped && !editing ? flareThresholds(symptomList, entries, new Date()) : null),
    [grouped, editing, symptomList, entries]
  );

  // Keep the focused period valid when tracking mode changes
  useEffect(() => {
    if (!timePeriods.some((p) => p.id === focus.period)) setFocus((f) => ({ ...f, period: defaultPeriod() }));
  }, [timePeriods]); // eslint-disable-line react-hooks/exhaustive-deps

  // Desktop starts with the first row focused so the keyboard works immediately
  useEffect(() => {
    if (isDesktop && focus.id === null && rows.length > 0) {
      setFocus((f) => ({ ...f, id: rows[0].id }));
    }
  }, [isDesktop, rows, focus.id]);


  const stripKeys = useMemo(() => getStripDateKeys(selectedDate, 14), [dateKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const strips = useMemo(() => {
    if (!isDesktop) return {};
    const out = {};
    activeSymptoms.forEach((s) => { out[s.id] = getSeverityStrip(entries, s.id, stripKeys); });
    return out;
  }, [isDesktop, activeSymptoms, entries, stripKeys]);

  const entryFor = (symptom, periodId) => entries[`${dateKey}-${symptom.id}-${periodId}`];
  // Notes on today's ratings (spoken in talk mode), labelled by period when there is more than one
  const rowNotes = (symptom) => timePeriods
    .map((p) => [p, entryFor(symptom, p.id)?.note])
    .filter(([, note]) => note)
    .map(([p, note]) => (timePeriods.length > 1 ? `${p.label}: ${note}` : note))
    .join(' · ');

  const counts = timePeriods.map((p) => {
    const applicable = activeSymptoms.filter((s) => isApplicable(s, p.id));
    return { label: p.label, done: applicable.filter((s) => entryFor(s, p.id)).length, total: applicable.length };
  });
  const hasEntriesToday = counts.some((c) => c.done > 0);

  const advance = useCallback((fromId, periodId, dir = 1) => {
    const from = rows.findIndex((s) => s.id === fromId);
    const idx = stepIndex(rows, from, dir, (s) => isApplicable(s, periodId));
    if (idx >= 0) setFocus({ id: rows[idx].id, period: periodId });
  }, [rows]);

  const rate = (symptom, periodId, severity, { stay = false } = {}) => {
    // Mobile: remember where the rating keys sit on screen so the next row's keys can be scrolled to the same spot
    if (!isDesktop && !stay) {
      const keys = rootRef.current?.querySelector('.lr-row.open .lr-keys');
      if (keys) thumbAnchor.current = { top: keys.getBoundingClientRect().top, at: Date.now() };
    }
    // Filling a blank jumps to the next blank slot below; correcting an existing value stays on the row
    const wasBlank = !entryFor(symptom, periodId);
    quickLog(symptom.id, severity, periodId);
    if (stay || !wasBlank) return;
    const from = rows.findIndex((s) => s.id === symptom.id);
    const idx = nextIndexBelow(rows, from, (s) => isApplicable(s, periodId) && !entryFor(s, periodId));
    if (idx >= 0) setFocus({ id: rows[idx].id, period: periodId });
  };

  // After a mobile rating advances to the next row, scroll so its keys land under the thumb
  useLayoutEffect(() => {
    const anchor = thumbAnchor.current;
    thumbAnchor.current = null;
    if (!anchor || Date.now() - anchor.at > 500) return;
    const keys = rootRef.current?.querySelector('.lr-row.open .lr-keys');
    if (!keys) return;
    let scroller = keys.parentElement;
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const delta = keys.getBoundingClientRect().top - anchor.top;
    if (Math.abs(delta) > 1) (scroller || window).scrollBy({ top: delta, behavior: 'smooth' });
  }, [focus.id, focus.period]);

  const clearEntry = (symptom, periodId) => {
    const key = `${dateKey}-${symptom.id}-${periodId}`;
    if (!entries[key]) return;
    setEntries((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    haptic('light');
    setLastAction(`Cleared ${symptom.name}`);
  };

  // Desktop keyboard entry
  useEffect(() => {
    if (!isDesktop || editing || !keyboardEnabled) return;
    const onKey = (e) => {
      if (isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const symptom = rows.find((s) => s.id === focus.id);
      if (!symptom) return;
      if (/^[0-5]$/.test(e.key)) {
        if (isApplicable(symptom, focus.period)) rate(symptom, focus.period, Number(e.key));
      } else if (e.key === 'n' || e.key === 'N') {
        if (isApplicable(symptom, focus.period)) rate(symptom, focus.period, NA_SEVERITY);
      } else if (e.key === 'ArrowDown') advance(symptom.id, focus.period, 1);
      else if (e.key === 'ArrowUp') advance(symptom.id, focus.period, -1);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const i = timePeriods.findIndex((p) => p.id === focus.period);
        const target = timePeriods[i + (e.key === 'ArrowLeft' ? -1 : 1)];
        if (target && isApplicable(symptom, target.id)) setFocus({ id: symptom.id, period: target.id });
      } else if (e.key === 'Backspace' || e.key === 'Delete') clearEntry(symptom, focus.period);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (!editing) return;
    const onKey = (e) => { if (e.key === 'Escape' && !isTyping(e.target)) setEditing(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, setEditing]);

  // ---- Edit mode ----
  const orderedActive = useMemo(
    () => symptoms.filter((s) => s.active).sort((a, b) => (a.order || 0) - (b.order || 0)),
    [symptoms]
  );
  const orderedSymptoms = useMemo(() => orderedActive.filter((s) => !isWellbeing(s)), [orderedActive]);
  const orderedWellbeing = useMemo(() => orderedActive.filter(isWellbeing), [orderedActive]);
  const hiddenSymptoms = useMemo(() => symptoms.filter((s) => !s.active), [symptoms]);

  // Search also finds hidden and deleted symptoms so they can be restored in place
  const hiddenMatches = useMemo(
    () => findHiddenMatches(symptomSearch, [['symptom', allSymptoms || symptoms]]),
    [symptomSearch, allSymptoms, symptoms]
  );
  const restoreMatch = (m) => {
    if (m.deleted) onRestoreDeleted?.('symptom', m.item);
    else { patchSymptom(m.item.id, { active: true }); setLastAction(`Restored ${m.item.name}`); }
  };

  const patchSymptom = (id, patch) =>
    setSymptoms((prev) => prev.map((s) => (s.id === id ? applySymptomPatch(s, patch) : s)));

  const commitName = (symptom, raw) => {
    const name = raw.trim();
    if (name) patchSymptom(symptom.id, { name });
  };

  const togglePeriod = (symptom, periodId) => {
    const all = timePeriods.map((p) => p.id);
    const current = symptom.applicablePeriods || all;
    const next = current.includes(periodId) ? current.filter((p) => p !== periodId) : [...current, periodId];
    if (next.length === 0) return; // must apply to at least one period
    patchSymptom(symptom.id, { applicablePeriods: next.length === all.length ? null : next });
  };

  // ---- Groups ----
  // A group lives on its symptoms (`group` + `groupOrder`), so every change here is a patch to symptoms
  const groupOrderOf = (name) => {
    const member = symptoms.find((s) => s.group === name && typeof s.groupOrder === 'number');
    return member ? member.groupOrder : nextGroupOrder(symptoms);
  };
  const setGroup = (ids, name, { suggested = false } = {}) => {
    const idSet = new Set(ids);
    const patch = name ? { group: name, groupOrder: groupOrderOf(name) } : { group: null };
    setSymptoms((prev) => prev.map((s) => (idSet.has(s.id) ? applySymptomPatch(s, patch) : s)));
    if (name) setDraftGroups((prev) => prev.filter((g) => g !== name));
    if (name && !hasGroups) setGroupBy('groups');
    setSuggestedIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => (suggested ? next.add(id) : next.delete(id)));
      return next;
    });
  };
  const groupExists = (name) => [...groupNames(symptoms), ...draftGroups].some((g) => g.toLowerCase() === name.toLowerCase());
  const renameGroup = (from, raw) => {
    const to = raw.trim();
    if (!to || to === from) return;
    if (groupExists(to) && to.toLowerCase() !== from.toLowerCase()) { setLastAction(`A group called ${to} already exists`); return; }
    if (draftGroups.includes(from)) { setDraftGroups((prev) => prev.map((g) => (g === from ? to : g))); return; }
    setSymptoms((prev) => prev.map((s) => (s.group === from ? applySymptomPatch(s, { group: to }) : s)));
    setLastAction(`Renamed ${from} to ${to}`);
  };
  const deleteGroup = (name) => {
    setDraftGroups((prev) => prev.filter((g) => g !== name));
    const members = symptoms.filter((s) => s.group === name).map((s) => s.id);
    if (members.length > 0) { setGroup(members, null); setLastAction(`${name} removed. Its symptoms are ungrouped, nothing was deleted`); }
  };
  const addGroup = (raw) => {
    setAddingGroup(false);
    const name = raw.trim();
    if (!name) return;
    if (groupExists(name)) { setLastAction(`A group called ${name} already exists`); return; }
    setDraftGroups((prev) => [...prev, name]);
    if (!hasGroups) setGroupBy('groups');
  };
  // An empty group only lives while Edit is open
  useEffect(() => { if (!editing) setDraftGroups([]); }, [editing]);
  const commitGroupReorder = (fromName, toName) => {
    const names = reorder(groupNames(symptoms), fromName, toName);
    setSymptoms((prev) => prev.map((s) => {
      const i = names.indexOf(s.group);
      return i === -1 || s.groupOrder === i ? s : applySymptomPatch(s, { groupOrder: i });
    }));
    haptic('medium');
  };
  // Suggestion box: flare history first, names for the rest. Nothing changes until Apply.
  const openProposal = () => {
    const active = symptoms.filter((s) => s.active && !isWellbeing(s)).sort((a, b) => (a.order || 0) - (b.order || 0));
    setProposal(suggestGrouping(active, entries, new Date(), availableGroups(symptoms, draftGroups)));
  };
  // replace = false files only what is still ungrouped; replace = true re-files everything the way the proposal has it
  const applyProposal = (replace) => {
    const existing = groupNames(symptoms);
    const orderFor = new Map();
    let next = replace ? 0 : nextGroupOrder(symptoms);
    proposal.forEach((g) => {
      const member = !replace && symptoms.find((s) => s.group === g.name && typeof s.groupOrder === 'number');
      orderFor.set(g.name, member ? member.groupOrder : next++);
    });
    const target = new Map();
    proposal.forEach((g) => g.rows.forEach((r) => target.set(r.id, g.name)));
    setSymptoms((prev) => prev.map((s) => {
      if (!s.active) return s;
      if (!replace && s.group) return s;
      const name = target.get(s.id);
      if (!name) return replace && s.group ? applySymptomPatch(s, { group: null }) : s;
      return applySymptomPatch(s, { group: name, groupOrder: orderFor.get(name) });
    }));
    const count = [...target.keys()].filter((id) => replace || !symptoms.find((s) => s.id === id)?.group).length;
    setSuggestedIds(new Set([...target.keys()]));
    setProposal(null);
    setGroupBy('groups');
    setLastAction(replace && existing.length > 0
      ? 'Replaced your groups with the suggestion. Rename or move anything you like'
      : `Grouped ${count} symptom${count === 1 ? '' : 's'}. Rename or move anything you like`);
  };

  // Nothing is written until a name is committed, so an abandoned row leaves no trace
  const addSymptom = (raw, kind) => {
    setAdding(false);
    setAddingWellbeing(false);
    const wellbeing = kind === WELLBEING;
    const name = raw.trim();
    if (!name) return;
    const existing = symptoms.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (!existing.active) patchSymptom(existing.id, { active: true });
      setLastAction(existing.active ? `${existing.name} already exists` : `${existing.name} restored`);
      return;
    }
    const maxOrder = Math.max(-1, ...orderedActive.map((s) => s.order || 0));
    const symptom = { id: makeId(name), name, active: true, order: maxOrder + 1, ...(wellbeing ? { kind: WELLBEING } : {}) };
    // Once groups are in use, a new symptom is filed by its name. It is only a suggestion (marked ✦).
    const suggestion = !wellbeing && groupNames(symptoms).length > 0 ? suggestGroup(name, '', availableGroups(symptoms, draftGroups)) : null;
    if (suggestion) {
      symptom.group = suggestion;
      symptom.groupOrder = groupOrderOf(suggestion);
      setDraftGroups((prev) => prev.filter((g) => g !== suggestion));
      setSuggestedIds((prev) => new Set([...prev, symptom.id]));
    }
    symptom.history = [createSymptomHistoryEntry(symptom)];
    setSymptoms((prev) => [...prev, symptom]);
    setLastAction(wellbeing ? 'Wellbeing signal added' : suggestion ? `Symptom added to ${suggestion} (suggested)` : 'Symptom added');
  };

  const revertTo = (symptom, historyIndex) => {
    const state = reconstructSymptomStateAtEntry(symptom.history || [], historyIndex);
    if (!state) return;
    patchSymptom(symptom.id, { name: state.name || symptom.name, description: state.description || '' });
    setLastAction(`Reverted ${symptom.name}`);
  };

  // `order` is the list as it now looks on screen: symptom ids with `group:<name>` headers between
  const commitReorder = (fromId, toId, dragGroup, order) => {
    if (dragGroup === 'groups') { commitGroupReorder(fromId, toId); return; }
    if (dragGroup === WELLBEING) {
      // Wellbeing rows only move among themselves: hand their existing order slots out in the new sequence
      const slots = orderedWellbeing.map((s) => s.order || 0);
      setSymptoms((prev) => prev.map((s) => {
        const i = order.indexOf(s.id);
        return i === -1 || s.order === slots[i] ? s : { ...s, order: slots[i] };
      }));
      return;
    }
    const isHeader = (id) => id.startsWith('group:');
    const at = order.indexOf(fromId);
    if (grouped) {
      // It belongs to whichever header it now sits under (dropped above them all: the first)
      const above = order.slice(0, at).reverse().find(isHeader) ?? order.find(isHeader);
      const name = above ? (above.slice(6) || null) : null;
      if (above && (symptoms.find((s) => s.id === fromId)?.group || null) !== name) setGroup([fromId], name);
    }
    // Sit beside a neighbour in the same section: before the row below, else after the row above
    const below = order[at + 1];
    const aboveRow = order[at - 1];
    const ids = orderedActive.map((s) => s.id).filter((id) => id !== fromId);
    const anchor = below && !isHeader(below) ? ids.indexOf(below) : aboveRow && !isHeader(aboveRow) ? ids.indexOf(aboveRow) + 1 : -1;
    if (anchor >= 0) {
      ids.splice(anchor, 0, fromId);
      setSymptoms((prev) => prev.map((s) => {
        const i = ids.indexOf(s.id);
        return i === -1 || s.order === i ? s : { ...s, order: i };
      }));
    }
  };

  const { gripProps, holdProps, rowClass: dragClass } = useReorderDrag(commitReorder);

  // Group menu on every edit row: groups in use, unused defaults, New group…, Ungrouped
  const renderGroupSelect = (symptom) => (namingFor === symptom.id ? (
    <DraftInput className="lr-input boxed lr-gname" value="" placeholder="Group name" autoFocus
      onCommit={(v) => { setNamingFor(null); const name = v.trim(); if (name) setGroup([symptom.id], groupNames(symptoms).find((g) => g.toLowerCase() === name.toLowerCase()) || name); }}
      onAbandon={() => setNamingFor(null)} />
  ) : (
    <span className="lr-gselect" style={{ '--c': groupColor(symptom.group) }}>
      <i />
      <select
        value={symptom.group || ''}
        aria-label={`Group for ${symptom.name}`}
        onChange={(e) => (e.target.value === NEW_GROUP ? setNamingFor(symptom.id) : setGroup([symptom.id], e.target.value || null))}
      >
        {availableGroups(symptoms, draftGroups).map((g) => <option key={g} value={g}>{g}</option>)}
        <option value="">Ungrouped</option>
        <option value={NEW_GROUP}>New group…</option>
      </select>
      {suggestedIds.has(symptom.id) && <em title="Suggested from the name. Change it here if it is wrong.">✦</em>}
    </span>
  ));

  // The rows on screen, top to bottom: the Edit page's previous / next walk them in this order
  const shownIds = () => sections.flatMap((sec) => sec.rows).map((r) => r.id);
  // "AM" / "PM" for a symptom tracked in one period only; nothing when it's in both
  const periodOnly = (symptom) => {
    const on = allPeriods.filter((p) => isApplicable(symptom, p.id));
    return on.length === 1 && allPeriods.length > 1 ? on[0].label : '';
  };
  const periodSummary = (symptom) => {
    if (timePeriods.length === 1) return '';
    const on = timePeriods.filter((p) => isApplicable(symptom, p.id));
    return on.length === timePeriods.length ? on.map((p) => p.label).join(' · ') : `${on[0].label} only`;
  };

  const removeSymptom = (symptom) => {
    if (onRemoveSymptom) onRemoveSymptom(symptom);
    else { patchSymptom(symptom.id, { active: false }); setLastAction(`Removed ${symptom.name} · history kept`); }
  };
  // Mobile: swipe a row left for Edit (the symptom's own page) and Remove
  const swipeActions = (symptom) => (isDesktop ? null : [
    ...(onEditItem ? [{ label: 'Edit', icon: swipeIcons.edit, onClick: () => onEditItem(symptom, shownIds()) }] : []),
    { label: 'Remove', icon: swipeIcons.hide, tone: 'warn', onClick: () => removeSymptom(symptom) },
  ]);

  const renderLog = (symptom) => (
    <ChangeLog history={symptom.history} format={formatSymptomChange} onRevert={(index) => revertTo(symptom, index)} />
  );

  const renderEditRow = (symptom, hidden) => {
    const expanded = expandedId === symptom.id;
    const fields = (
      <div className="lr-fields">
        <DraftInput className="lr-input name" value={symptom.name} placeholder="Name" onCommit={(v) => commitName(symptom, v)} />
        <DraftInput className="lr-input desc" value={symptom.description} placeholder="Add subtitle" onCommit={(v) => patchSymptom(symptom.id, { description: v.trim() })} />
      </div>
    );
    const toggles = timePeriods.length > 1
      ? timePeriods.map((p) => (
          <button key={p.id} className={`lr-toggle ${isApplicable(symptom, p.id) ? 'on' : ''}`} onClick={() => togglePeriod(symptom, p.id)}>{p.label}</button>
        ))
      : <span />;
    const actions = hidden ? (
      <>
        <button className="lr-link" onClick={() => patchSymptom(symptom.id, { active: true })}>Bring back</button>
        {onDeleteSymptom && <button className="lr-link danger" onClick={() => onDeleteSymptom(symptom)}>Delete for good</button>}
      </>
    ) : (
      <button className="lr-link" onClick={() => removeSymptom(symptom)}>Remove</button>
    );
    const toggleExpand = () => setExpandedId(expanded ? null : symptom.id);
    const wellbeing = isWellbeing(symptom);
    const reorderGroup = wellbeing ? WELLBEING : 'default';
    // Which way the number reads. Switching keeps every rating; only its meaning and colour flip.
    const kindToggle = (
      <>
        <button className={`lr-toggle kind ${wellbeing ? '' : 'on'}`} onClick={() => wellbeing && patchSymptom(symptom.id, { kind: 'symptom' })}>Symptom</button>
        <button className={`lr-toggle kind ${wellbeing ? 'on' : ''}`} onClick={() => !wellbeing && patchSymptom(symptom.id, { kind: WELLBEING, group: null })}>Wellbeing</button>
      </>
    );
    const rowClass = [
      'lr-row lr-cols',
      hidden ? 'lr-hidden' : '',
      expanded ? 'expanded' : '',
      dragClass(symptom.id),
    ].join(' ');

    return (
      <div key={symptom.id} className={rowClass} data-reorder-id={hidden ? undefined : symptom.id} data-reorder-group={hidden ? undefined : reorderGroup}>
        {hidden ? <span /> : <span className="lr-grip" {...gripProps(symptom.id, reorderGroup)}>⠿</span>}
        {isDesktop ? (
          <>
            {fields}
            {hidden || wellbeing ? <span /> : renderGroupSelect(symptom)}
            {toggles}
            <div className="lr-rowacts">
              <button className="lr-link" onClick={toggleExpand}>{expanded ? 'Close' : 'History'}</button>
              {actions}
            </div>
          </>
        ) : (
          <>
            <div className="lr-name" onClick={toggleExpand}>{symptom.name || 'Untitled'}{symptom.description && <small>{subtext(symptom.description)}</small>}</div>
            <div className="lr-sum" onClick={toggleExpand}>{periodSummary(symptom)}</div>
            <button className="lr-link" onClick={toggleExpand}>{expanded ? '▴' : '▾'}</button>
          </>
        )}
        {expanded && (
          <div className="lr-panel">
            {!isDesktop && fields}
            {!isDesktop && !hidden && !wellbeing && <div className="lr-prow"><span>Group</span>{renderGroupSelect(symptom)}</div>}
            <div className="lr-prow"><span>Type</span>{kindToggle}</div>
            {!isDesktop && timePeriods.length > 1 && <div className="lr-prow"><span>Tracked in</span>{toggles}</div>}
            {renderLog(symptom)}
            {!isDesktop && <div className="lr-prow">{actions}</div>}
          </div>
        )}
      </div>
    );
  };

  // Desktop: a click on a symptom's name edits it right there in the list (no edit mode)
  const renderInline = (symptom) => {
    const wellbeing = isWellbeing(symptom);
    return (
      <div className="lr-inline" onClick={(e) => e.stopPropagation()}>
        <div className="lr-fields">
          <DraftInput className="lr-input boxed name" value={symptom.name} placeholder="Name" autoFocus onCommit={(v) => commitName(symptom, v)} />
          <DraftInput className="lr-input boxed desc" value={symptom.description} placeholder="Add subtitle" onCommit={(v) => patchSymptom(symptom.id, { description: v.trim() })} />
        </div>
        <div className="lr-inline-row">
          {!wellbeing && <label>Group {renderGroupSelect(symptom)}</label>}
          {timePeriods.length > 1 && (
            <label>Tracked in {timePeriods.map((p) => (
              <button key={p.id} className={`lr-toggle ${isApplicable(symptom, p.id) ? 'on' : ''}`} onClick={() => togglePeriod(symptom, p.id)}>{p.label}</button>
            ))}</label>
          )}
          <label>Type
            <button className={`lr-toggle kind ${wellbeing ? '' : 'on'}`} onClick={() => wellbeing && patchSymptom(symptom.id, { kind: 'symptom' })}>Symptom</button>
            <button className={`lr-toggle kind ${wellbeing ? 'on' : ''}`} onClick={() => !wellbeing && patchSymptom(symptom.id, { kind: WELLBEING, group: null })}>Wellbeing</button>
          </label>
          <span className="lr-spacer" />
          <button className="lr-link" onClick={() => { removeSymptom(symptom); setExpandedId(null); }}>Remove</button>
          <button className="dn-btn" onClick={() => setExpandedId(null)}>Done</button>
        </div>
        {renderLog(symptom)}
      </div>
    );
  };

  // The flare question: the viewed day matches the learned flare pattern (or, before one is learned,
  // several items are clearly above normal), not answered yet
  const flare = useMemo(
    () => (onFlareAnswer && !flareAnswered(dayNote) ? flarePrompt(symptoms, entries, selectedDate, dailyNotes) : null),
    [onFlareAnswer, dayNote, symptoms, entries, dateKey, dailyNotes], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const flareDue = !editing && !!flare?.due && !flareSkipped.has(dateKey);
  // Wait for a pause in logging before the pop-up opens, so it doesn't interrupt mid-entry
  const [flareOpen, setFlareOpen] = useState(false);
  useEffect(() => {
    if (!flareDue) { setFlareOpen(false); return undefined; }
    const t = setTimeout(() => setFlareOpen(true), 1500);
    return () => clearTimeout(t);
  }, [flareDue, dateKey]);
  const flareCard = flareDue && flareOpen && (
    <FlareCheck
      key={dateKey}
      up={flare.up}
      learned={flare.learned}
      isToday={selectedDate.toDateString() === new Date().toDateString()}
      onAnswer={({ flare: yes, causes }) => { onFlareAnswer(flareNoteLine({ flare: yes, up: flare.up, causes })); setLastAction("Saved to the day's note"); }}
      onDismiss={() => setFlareSkipped((prev) => new Set(prev).add(dateKey))}
    />
  );

  // ---- Render ----
  const rootClass = `lr sym ${isDesktop ? 'desktop' : 'mobile'} ${editing ? 'edit' : ''}${showAll ? ' all' : ''}`;
  const rootStyle = { '--lr-periods': timePeriods.length };

  // Scope + actions live in the nav's context bar (desktop) or the second row of the mobile top bar
  const toggleEdit = () => { setEditing(!editing); setExpandedId(null); setNamingFor(null); setAddingGroup(false); setProposal(null); };
  const ungroupedIds = new Set(symptoms.filter((s) => s.active && !s.group).map((s) => s.id));
  const proposalFiles = proposal ? proposal.flatMap((g) => g.rows).filter((r) => ungroupedIds.has(r.id)).length : 0;
  const proposalPanel = proposal && (
    <div className="lr-suggest">
      <div className="lr-suggest-head">
        <b>Suggested grouping</b>
        <small>Nothing changes until you apply it. You can rename or move anything afterwards.</small>
      </div>
      {proposal.length === 0 ? (
        <p>No suggestion yet. There is not enough flare history, and none of the names match Gut, Mood, Nerve &amp; pain or Skin.</p>
      ) : proposal.map((g) => (
        <div className="lr-suggest-row" key={g.name} style={{ '--c': groupColor(g.name) }}>
          <i /><b>{g.name}</b>
          <span>{g.rows.map((r) => r.name).join(' · ')}</span>
          <small>{g.source === 'history' ? 'from your flare history' : 'from the name'}</small>
        </div>
      ))}
      <div className="lr-suggest-acts">
        {hasGroups && proposal.length > 0 && (
          <small>{proposalFiles === 0
            ? 'Everything this can place is already in one of your groups.'
            : `Apply files the ${proposalFiles} symptom${proposalFiles === 1 ? '' : 's'} you have not grouped. Your own groups stay as they are.`}</small>
        )}
        <span className="lr-spacer" />
        <button className="dn-btn" onClick={() => setProposal(null)}>Dismiss</button>
        {hasGroups && proposal.length > 0 && <button className="dn-btn" onClick={() => { if (confirm('Replace your current groups with this suggestion? Symptoms and their history are not affected.')) applyProposal(true); }}>Replace my groups</button>}
        {proposal.length > 0 && <button className="dn-btn primary" disabled={hasGroups && proposalFiles === 0} onClick={() => applyProposal(!hasGroups)}>Apply</button>}
      </div>
    </div>
  );
  const bar = barSlot ? createPortal(
    <>
      {editing && <span className="dn-progress"><b>{orderedActive.length}</b> active</span>}
      {/* Grouping help sits with the grouping control it affects */}
      {editing && <button className={`dn-btn ${proposal ? 'on' : ''}`} onClick={() => (proposal ? setProposal(null) : openProposal())}>Suggest grouping</button>}
      <span className="lr-spacer" />
      {isDesktop && !editing && <button className="dn-btn ghost" onClick={onEditNote}>Notes</button>}
      {editing && <button className="dn-btn primary" onClick={toggleEdit}>Done</button>}
    </>,
    barSlot
  ) : null;

  if (editing) {
    return (
      <div className={rootClass} style={rootStyle}>
        {bar}
        {isDesktop && (
          <div className="lr-head lr-cols">
            <div /><div>NAME AND DESCRIPTION</div><div>GROUP</div>
            {timePeriods.length > 1 ? <div className="c lr-spanall">TRACKED IN</div> : <div />}
            <div />
          </div>
        )}
        {proposal && proposalPanel}
        {grouped ? groupSymptoms(orderedSymptoms, draftGroups).map((sec) => {
          const key = sec.name ?? '';
          const draft = sec.name !== null && sec.rows.length === 0;
          return (
            <div key={`g-${key}`}>
              <div
                className={`lr-ghead edit ${sec.name !== null && !draft ? dragClass(sec.name) : ''}`}
                style={{ '--c': groupColor(sec.name) }}
                data-reorder-id={`group:${key}`} data-reorder-group="default"
              >
                {/* a second, inner target so group headers can also be reordered among themselves */}
                <span className="lr-ghead-in" data-reorder-id={sec.name !== null && !draft ? sec.name : undefined} data-reorder-group={sec.name !== null && !draft ? 'groups' : undefined}>
                  {sec.name !== null && !draft ? <span className="lr-grip" {...gripProps(sec.name, 'groups')}>⠿</span> : <span className="lr-grip u-hidden">⠿</span>}
                  <i />
                  {sec.name === null
                    ? <b>Ungrouped</b>
                    : <DraftInput className="lr-input lr-gname" value={sec.name} placeholder="Group name" onCommit={(v) => renameGroup(sec.name, v)} />}
                  <small>{draft ? 'Empty. Drag a symptom here, or pick it from a symptom\'s Group menu' : `${sec.rows.length} symptom${sec.rows.length === 1 ? '' : 's'}`}</small>
                  {sec.name !== null && <button className="lr-link" onClick={() => deleteGroup(sec.name)}>{draft ? 'Remove' : 'Delete group'}</button>}
                </span>
              </div>
              {sec.rows.map((s) => renderEditRow(s, false))}
            </div>
          );
        }) : orderedSymptoms.map((s) => renderEditRow(s, false))}
        {grouped && (addingGroup ? (
          <div className="lr-row lr-cols lr-add">
            <span className="lr-grip still">+</span>
            <div className="lr-fields">
              <DraftInput className="lr-input name" value="" placeholder="New group name" autoFocus onCommit={addGroup} onAbandon={() => setAddingGroup(false)} />
            </div>
          </div>
        ) : (
          <div className="lr-row lr-cols lr-add" onClick={() => setAddingGroup(true)}>
            <span className="lr-grip tap">+</span><div>Add group</div>
          </div>
        ))}
        {adding ? (
          <div className="lr-row lr-cols lr-add">
            <span className="lr-grip still">+</span>
            <div className="lr-fields">
              <DraftInput className="lr-input name" value="" placeholder="New symptom name" autoFocus onCommit={addSymptom} onAbandon={() => setAdding(false)} />
            </div>
          </div>
        ) : (
          <div className="lr-row lr-cols lr-add" onClick={() => setAdding(true)}>
            <span className="lr-grip tap">+</span><div>Add symptom</div>
          </div>
        )}
        <div className="lr-ghead edit" style={{ '--c': WELLBEING_COLOR }}>
          <span className="lr-ghead-in">
            <span className="lr-grip u-hidden">⠿</span>
            <i /><b>Wellbeing</b>
            <small>Higher is better · {orderedWellbeing.length} signal{orderedWellbeing.length === 1 ? '' : 's'}</small>
          </span>
        </div>
        {orderedWellbeing.map((s) => renderEditRow(s, false))}
        {addingWellbeing ? (
          <div className="lr-row lr-cols lr-add">
            <span className="lr-grip still">+</span>
            <div className="lr-fields">
              <DraftInput className="lr-input name" value="" placeholder="New wellbeing signal" autoFocus onCommit={(v) => addSymptom(v, WELLBEING)} onAbandon={() => setAddingWellbeing(false)} />
            </div>
          </div>
        ) : (
          <div className="lr-row lr-cols lr-add" onClick={() => setAddingWellbeing(true)}>
            <span className="lr-grip tap">+</span><div>Add wellbeing signal</div>
          </div>
        )}
        {hiddenSymptoms.length > 0 && (
          <>
            <div className="lr-sec clickable" onClick={() => setShowHidden((v) => !v)}>
              REMOVED · {hiddenSymptoms.length} · history kept<span>{showHidden ? 'Collapse' : 'Show'}</span>
            </div>
            {showHidden && hiddenSymptoms.map((s) => renderEditRow(s, true))}
          </>
        )}
      </div>
    );
  }

  // Desktop: add and restore live in the list too
  const desktopExtras = (
    <>
      {adding ? (
        <div className="lr-row lr-add lr-addline">
          <DraftInput className="lr-input name" value="" placeholder={view === 'wellbeing' ? 'New wellbeing signal' : 'New symptom name'} autoFocus onCommit={(v) => addSymptom(v, view === 'wellbeing' ? WELLBEING : undefined)} onAbandon={() => setAdding(false)} />
        </div>
      ) : (
        <div className="lr-row lr-add lr-addline" onClick={() => setAdding(true)}>{view === 'wellbeing' ? '+ Add wellbeing signal' : '+ Add symptom'}</div>
      )}
      {hiddenSymptoms.length > 0 && (
        <>
          <div className="lr-fold lr-foldsec" onClick={() => setListHidden((v) => !v)}>{listHidden ? '▾' : '▸'} Removed · {hiddenSymptoms.length} · history kept</div>
          {listHidden && hiddenSymptoms.map((s) => (
            <div key={s.id} className="lr-row lr-hiddenline">
              <div className="lr-name">{s.name}{s.description && <small>{subtext(s.description)}</small>}</div>
              <button className="lr-link" onClick={() => { patchSymptom(s.id, { active: true }); setLastAction(`Brought back ${s.name}`); }}>Bring back</button>
              {onDeleteSymptom && <button className="lr-link danger" onClick={() => onDeleteSymptom(s)}>Delete for good</button>}
            </div>
          ))}
        </>
      )}
    </>
  );

  const progressSlots = isDesktop || showAll ? [] : [...symptomList, ...wellbeingList].filter((x) => isApplicable(x, focus.period));
  return (
    <div ref={rootRef} className={rootClass} style={rootStyle}>
      {bar}
      {flareCard}
      {!isDesktop && onView && (
        <div className="u-seg lr-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={view !== 'wellbeing'} className={view !== 'wellbeing' ? 'on' : ''} onClick={() => onView('symptoms')}>Symptoms</button>
          <button type="button" role="tab" aria-selected={view === 'wellbeing'} className={view === 'wellbeing' ? 'on' : ''} onClick={() => onView('wellbeing')}>Wellbeing</button>
        </div>
      )}
      {/* Phone: one completion bar for the list on screen, like Supplements and Habits */}
      {!isDesktop && progressSlots.length > 0 && (
        <div className="lr-prog"><i style={{ width: `${Math.round((progressSlots.filter((x) => entryFor(x, focus.period)).length / progressSlots.length) * 100)}%` }} /></div>
      )}
      {symptomList.length + wellbeingList.length === 0 ? (
        hiddenMatches.length ? null : <>{<div className="lr-empty">{symptomSearch ? `Nothing matches "${symptomSearch}"` : onlyPeriod && activeSymptoms.some((x) => (view === 'wellbeing') === isWellbeing(x)) ? `Nothing tracked in ${onlyPeriod.label}.` : view === 'wellbeing' ? (isDesktop ? 'No wellbeing signals yet.' : 'No wellbeing signals yet. Tap + to add one.') : (isDesktop ? 'Nothing tracked yet.' : 'Nothing tracked yet. Tap + to add a symptom.')}</div>}{isDesktop && desktopExtras}</>
      ) : (
        <>
          {/* Phone with the AM | PM switch: the switch already says which, so no AM / PM heading */}
          {(isDesktop || (!onlyPeriod && !showAll)) && <div className="lr-head lr-cols">
            <div />
            {isDesktop && <div className="strip-h">LAST 14 DAYS</div>}
            {timePeriods.map((p) => <div className="c" key={p.id}>{allPeriods.length > 1 ? p.label : 'TODAY'}</div>)}
          </div>}
          {sections.map((sec) => {
            const key = sec.key;
            // Phone headers don't fold: no count or chevron there, the bar under the tabs shows progress
            const folded = isDesktop && sec.head && collapsed.has(key);
            const slots = sec.rows.filter((s) => isApplicable(s, focus.period));
            const badge = grouped && sec.name && thresholds ? flaringBadge(sec.rows, thresholds, entries, selectedDate) : null;
            // Phone: a group header takes part in the drag, the way it did in the old edit mode. A row
            // slides past it into the next group, and holding the header moves the whole group.
            const movable = !isDesktop && !symptomSearch && grouped && !sec.wellbeing;
            const named = movable && sec.name !== null && sec.name !== undefined;
            const headRow = sec.head && (
              <div className={`lr-ghead${isDesktop ? '' : ' u-sec'} ${folded ? 'folded' : ''}`} style={{ '--c': sec.color }} onClick={isDesktop ? () => toggleCollapsed(key) : undefined}
                {...(named ? { 'data-reorder-id': sec.name, 'data-reorder-group': 'groups', ...holdProps(sec.name, 'groups') } : {})}>
                <i /><b>{sec.label}</b>
                {sec.wellbeing && <small className="lr-ghint">higher is better</small>}
                {badge && <em className="lr-gbadge">{badge}</em>}
                {isDesktop && <span>{slots.filter((s) => entryFor(s, focus.period)).length}/{slots.length} logged</span>}
                {isDesktop && <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" /></svg>}
              </div>
            );
            const header = headRow && (movable
              ? <div key={`h-${key}`} data-reorder-id={`group:${key}`} data-reorder-group="default">{headRow}</div>
              : <Fragment key={`h-${key}`}>{headRow}</Fragment>);
            return [header, ...(folded ? [] : sec.rows.map((symptom, rowIndex) => {
            const open = focus.id === symptom.id;
            const done = !showAll && timePeriods.every((p) => !isApplicable(symptom, p.id) || entryFor(symptom, p.id));
            const currentPeriod = timePeriods.find((p) => p.id === focus.period);
            const current = entryFor(symptom, focus.period);
            // Until this slot is rated, outline the value picked last time
            const lastSeverity = open && !current ? getLastSeverity(entries, symptom.id, focus.period, selectedDate) : null;
            return (
              <SwipeRow key={symptom.id} actions={swipeActions(symptom)} className={groupPos(rowIndex, sec.rows.length)}
                hold={isDesktop || symptomSearch ? undefined : holdProps(symptom.id, isWellbeing(symptom) ? WELLBEING : 'default')}
                rowProps={isDesktop || symptomSearch ? undefined : { 'data-reorder-id': symptom.id, 'data-reorder-group': isWellbeing(symptom) ? WELLBEING : 'default' }}>
              <div
                className={`lr-row lr-cols${isDesktop ? '' : ' u-row'} ${open ? 'open' : ''} ${done ? 'done' : ''}`}
                // Desktop: the row under the mouse is the selected row. Uses mousemove, not mouseenter, so rows
                // sliding under a resting cursor (scrolling, arrow keys) don't steal the keyboard selection.
                onMouseMove={isDesktop && !open ? () => {
                  const period = isApplicable(symptom, focus.period) ? focus.period : timePeriods.find((p) => isApplicable(symptom, p.id)).id;
                  setFocus({ id: symptom.id, period });
                } : undefined}
                onClick={() => {
                  if (showAll) { onEditItem?.(symptom, shownIds()); return; }
                  if (open && !isDesktop) { setFocus((f) => ({ ...f, id: null })); return; }
                  const period = isApplicable(symptom, focus.period) ? focus.period : timePeriods.find((p) => isApplicable(symptom, p.id)).id;
                  setFocus({ id: symptom.id, period });
                }}
              >
                <div className="lr-name">
                  {pinnedSymptoms?.has(symptom.id) && <span className="lr-pin">⊙</span>}
                  {isDesktop
                    ? <span className="lr-nametext" title="Rename, group or remove" onClick={(e) => { e.stopPropagation(); setExpandedId(expandedId === symptom.id ? null : symptom.id); }}>{symptom.name}</span>
                    : symptom.name}{symptom.description && <small>{subtext(symptom.description)}</small>}
                  {rowNotes(symptom) && <span className="lr-noted" title={rowNotes(symptom)}>{open && !isDesktop ? rowNotes(symptom) : 'note'}</span>}
                </div>
                {/* Desktop: while a row is open, the rating keys take the chart's place on the same row */}
                {isDesktop && open && isApplicable(symptom, focus.period) && (
                  <div className="lr-ikeys" onClick={(e) => e.stopPropagation()}>
                    {[...SEVERITIES, NA_SEVERITY].map((n) => {
                      const selected = current?.severity === n;
                      return (
                        <button
                          key={n}
                          className={`${n === NA_SEVERITY ? 'na' : ''} ${selected ? 'on' : lastSeverity === n ? 'last' : ''}`}
                          style={n === NA_SEVERITY ? undefined : { '--c': STRIP_COLOR[colorIndex(symptom, n)], '--bg': SEV_BG[colorIndex(symptom, n)], '--fg': SEV_FG[colorIndex(symptom, n)] }}
                          title={selected ? 'Click again to clear' : lastSeverity === n ? 'Last time' : undefined}
                          onClick={() => (selected ? clearEntry(symptom, focus.period) : rate(symptom, focus.period, n, { stay: true }))}
                        >
                          {n === NA_SEVERITY ? 'N/A' : n}
                        </button>
                      );
                    })}
                  </div>
                )}
                {isDesktop && !(open && isApplicable(symptom, focus.period)) && (
                  <div className="lr-strip sev" title="Open history" onClick={(e) => { e.stopPropagation(); onOpenGraph?.(symptom.id); }}>
                    {(strips[symptom.id] || []).map((v, i) => (
                      <i key={i} className={v === null ? '' : 'v'} style={v === null ? undefined : { '--c': STRIP_COLOR[colorIndex(symptom, Math.round(v))] }} />
                    ))}
                  </div>
                )}
                {showAll && <span className="lr-ptag">{periodOnly(symptom)}</span>}
                {!showAll && timePeriods.map((p) => {
                  if (!isApplicable(symptom, p.id)) return <span key={p.id} className="lr-pill none">–</span>;
                  const entry = entryFor(symptom, p.id);
                  const cur = open && focus.period === p.id ? ' cur' : '';
                  const select = (e) => { e.stopPropagation(); setFocus({ id: symptom.id, period: p.id }); };
                  if (!entry) return <button key={p.id} className={`lr-pill empty${cur}`} onClick={select}>·</button>;
                  if (entry.severity === NA_SEVERITY) return <button key={p.id} className={`lr-pill na${cur}`} onClick={select}>N/A</button>;
                  return (
                    <button key={p.id} className={`lr-pill sev${cur}`} style={{ '--bg': SEV_BG[colorIndex(symptom, entry.severity)], '--fg': SEV_FG[colorIndex(symptom, entry.severity)] }} onClick={select}>
                      {entry.severity}
                    </button>
                  );
                })}
                {!isDesktop && !showAll && open && currentPeriod && isApplicable(symptom, focus.period) && (
                  <div className="lr-keys" onClick={(e) => e.stopPropagation()}>
                    {SEVERITIES.map((n) => (
                      <button
                        key={n}
                        className={`lr-key ${current?.severity === n ? 'sev' : lastSeverity === n ? 'last' : ''}`}
                        style={current?.severity === n ? { '--bg': SEV_BG[colorIndex(symptom, n)], '--fg': SEV_FG[colorIndex(symptom, n)] } : lastSeverity === n ? { '--c': STRIP_COLOR[colorIndex(symptom, n)] } : undefined}
                        onClick={() => rate(symptom, focus.period, n)}
                      >
                        {n}
                      </button>
                    ))}
                    <button className="lr-key wide" onClick={() => rate(symptom, focus.period, NA_SEVERITY)}>N/A</button>
                    {current && <button className="lr-key wide" onClick={() => clearEntry(symptom, focus.period)}>Clear</button>}
                    <button className="lr-key wide" onClick={() => onOpenGraph?.(symptom.id)}>History</button>
                  </div>
                )}
                {isDesktop && expandedId === symptom.id && renderInline(symptom)}
              </div>
              </SwipeRow>
            );
            }))];
          })}
          {isDesktop && desktopExtras}
          {isDesktop && (
            <div className="lr-hintbar">
              <span><i className="lr-lastdot" />last time</span>
              <span><kbd>0</kbd>–<kbd>5</kbd> rate</span>
              <span><kbd>N</kbd> n/a</span>
              <span><kbd>↑</kbd><kbd>↓</kbd> move</span>
              {timePeriods.length > 1 ? (
                <>
                  <span><kbd>←</kbd><kbd>→</kbd> {timePeriods.map((p) => p.label).join('/')}</span>
                  <span><kbd>[</kbd><kbd>]</kbd> day</span>
                </>
              ) : (
                <span><kbd>←</kbd><kbd>→</kbd> day</span>
              )}
              <span><kbd>⌫</kbd> clear</span>
            </div>
          )}
        </>
      )}
      <HiddenSearchResults matches={hiddenMatches} onRestore={restoreMatch} />
    </div>
  );
}
