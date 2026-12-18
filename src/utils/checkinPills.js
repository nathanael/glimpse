// What the Pills list shows for a day, and how the check-in's Supplements step splits that same list.
// One source for both screens, so the step can never show less than Pills does.
import { getDateKey, isScheduledForDate, isAutoTaken } from './helpers';

const entryFor = (entries, dateKey, id) => entries?.[`${dateKey}-${id}`];

// Pills: `due` = on the list and scheduled that day; `extra` = anything else logged that day
// (ad hoc, hidden or off-schedule), shown under 'Added today'.
export const pillsFor = (items, entries, date) => {
  const dateKey = getDateKey(date);
  const live = (items || []).filter((i) => !i.deletedAt);
  const due = live.filter((i) => i.active && isScheduledForDate(i.schedule, date));
  const dueIds = new Set(due.map((i) => i.id));
  const extra = live.filter((i) => !dueIds.has(i.id) && entryFor(entries, dateKey, i.id));
  return { dateKey, due, extra };
};

// The Supplements step: every row Pills shows, split in two. `untaken` = due and not checked;
// `taken` = everything checked that day (by hand, copied from yesterday, Match yesterday, added today).
export const askGroups = (items, entries, date) => {
  const { dateKey, due, extra } = pillsFor(items, entries, date);
  const untaken = due.filter((i) => !entryFor(entries, dateKey, i.id));
  const taken = [...due, ...extra].filter((i) => entryFor(entries, dateKey, i.id));
  return { untaken, taken };
};

// Does the step need to open for this day? Something due is unchecked, or (when `review`) something
// was checked for him, not by him, and he hasn't looked it over yet.
export const needsAsk = (items, entries, date, { review = false } = {}) => {
  const { dateKey, due } = pillsFor(items, entries, date);
  return due.some((i) => {
    const e = entryFor(entries, dateKey, i.id);
    return !e || (review && isAutoTaken(e));
  });
};

// Yesterday is asked (once) only when nothing at all was checked that day
export const nothingCheckedOn = (items, entries, date) => {
  const { dateKey, due } = pillsFor(items, entries, date);
  return due.length > 0 && !due.some((i) => entryFor(entries, dateKey, i.id));
};
