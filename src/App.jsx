import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, useDeferredValue } from 'react';
import { useLocalStorage, useLocalStorageSet } from './hooks/useLocalStorage';
import { useFirebase } from './hooks/useFirebase';
import { useSyncEngine } from './hooks/useSyncEngine';
import { useDesktopMode } from './hooks/useMediaQuery';
import { useGarminSync } from './hooks/useGarminSync';
import { useGarminSleep } from './hooks/useGarminSleep';
import { detectDataShrink, restoreSnapshot } from './utils/snapshots';
import {
  STORAGE_KEY_SYMPTOMS,
  STORAGE_KEY_ENTRIES,
  STORAGE_KEY_NOTES,
  STORAGE_KEY_MODE,
  STORAGE_KEY_STACK_ITEMS,
  STORAGE_KEY_STACK_ENTRIES,
  STORAGE_KEY_PINNED,
  STORAGE_KEY_COPY_DAYS,
  STORAGE_KEY_TALK_ENGINE,
  STORAGE_KEY_TALK_SHOW_COST,
  STORAGE_KEY_INPUT_ITEMS,
  STORAGE_KEY_INPUT_ENTRIES,
  STORAGE_KEY_MEALS,
  STORAGE_KEY_BLOOD_PRESSURE,
  STORAGE_KEY_AI_NOTES,
  severityColors,
  NA_SEVERITY,
  trackingModes,
  defaultSymptoms,
  defaultStackItems,
  SWIPE_THRESHOLD,
  SWIPE_TIME_LIMIT,
  GARMIN_SYNC_ENABLED,
} from './utils/constants';
import {
  getDateKey,
  createHistoryEntry,
  noteText,
  formatDate,
  getCurrentTimePeriod,
  isMobile,
  isStandalone,
  haptic,
  isScheduledForDate,
  isAutoTaken,
  generateAIDataExport,
  generateSampleData,
  generateSampleStackData,
  getInsights,
  exportCSV,
} from './utils/helpers';
import { clearDay, restoreDay } from './utils/listHelpers';
import { liveItems, markDeleted, restoreDeleted, isExpired, removeEntriesFor, isDeleted, countEntriesFor } from './utils/softDelete';
import { applySymptomPatch } from './utils/symptomHistory';
import { usualDoses } from './utils/doseSlider';
import { repeatedEntries } from './utils/dailyFactors';
import { supplementsTaken, factorsLogged } from './utils/homeSummary';
import { pillsFor } from './utils/checkinPills';
import { FACTOR_LABEL, FACTORS_LABEL } from './utils/labels';
import { healthTrend, lastSleep, bpTrend, healthMonth, protocolMonth, sleepMonth, flareMonth, wellbeingMonth } from './utils/homeStats';

// Components
import Header from './components/Header';
import Home from './components/Home';
import { currentFlare, FLARE_ENDED, unusualToday, flareNoteLine, flarePeriods, learnFlarePattern } from './utils/flareCheck';
import FlareCheck from './components/FlareCheck';
import BottomNav from './components/BottomNav';
import DesktopToolbar from './components/DesktopToolbar';
import RapidEntry from './components/RapidEntry';
import SimpleProtocol from './components/SimpleProtocol';
import TalkMode from './components/TalkMode';
import TalkCostCard from './components/TalkCostCard';
import { primePlayback } from './voice/pcmAudio';
import { primeRemoteAudio } from './voice/webrtcConnection';
import SymptomRows from './components/SymptomRows';
import UndoToast from './components/UndoToast';
import ProtocolRows from './components/ProtocolRows';
import BloodPressure from './components/BloodPressure';
import SleepNight from './components/SleepNight';
import { mealKey } from './food/mealKey';
import { trackingDayStatus, trackingDayCount, protocolDayStatus } from './utils/dayStatus';
import { lastValue as bpLastValue } from './utils/bloodPressure';
import { mergeBackupMeals } from './food/mealBackup';
import Calendar from './components/Calendar';
import Insights from './components/Insights';
import SleepTab from './components/SleepTab';
import ProtocolPlan from './components/ProtocolPlan';
import { scheduleFixes, relinks } from './protocolPlan/listSync';
import { doseFixes, carriedDose } from './protocolPlan/doseSteps';
import PlanAlerts from './components/PlanAlerts';
import PlanHideSheet from './components/PlanHideSheet';
import { useProtocolPlan } from './hooks/useProtocolPlan';
import { stackItemFrom, inputItemFrom, groupItems, planItemsView, resolveSelection, planTag, phaseOf, findByName, planForDef, isPhase, moveStart } from './protocolPlan/plan';
import ItemPanel from './components/ItemPanel';
import { splitLongDescriptions } from './utils/itemNotes';
import { makeId } from './utils/listHelpers';
import { applySupplementPatch, applyInputPatch } from './utils/protocolHistory';
import Settings from './components/Settings';
import Export from './components/Export';
import NoteModal from './components/NoteModal';
import NotesList from './components/NotesList';
import { dayLabel } from './utils/dayNotes';
import VoiceNote from './components/VoiceNote';
import { appendToNote } from './utils/voiceNote';
import SymptomGraph from './components/SymptomGraph';
import { isWellbeing, missingStarters, WELLBEING_LABELS } from './utils/wellbeing';
import { lostSymptomsToRestore } from './utils/lostSymptoms';
import { CHECKIN_BLOCKS_KEY } from './utils/checkinBlocks';
import SupplementGraph from './components/SupplementGraph';
import AddFlow from './components/AddFlow';
import Manage from './components/Manage';
import ItemPage from './components/ItemPage';
import { Welcome, useGuide } from './components/Guide';
import { TRACKS_KEY, DEFAULT_PICKS, tracksOf, blocksForTracks, addTrack } from './utils/tracks';
import { push } from './components/pageSlide';
import { firstLook, hasHistory, shouldSwitchOff, saveGuide, guideActive, needsWelcome, startGuide } from './utils/guide';

function App() {
  // App mode: 'home' (the easy-mode landing screen), 'symptoms' or 'stack'
  const [appMode, setAppMode] = useState('home');
  // Protocol sub-view: 'stack' or 'inputs'
  const scrollContainerRef = useRef(null);

  // Firebase (auth only)
  const firebase = useFirebase();

  // Shared ref: prevents feedback loops when applying cloud data to local state.
  // When true, useLocalStorage onChange callbacks skip notifying the sync engine.
  const isApplyingCloudRef = useRef(false);

  // Ref to hold the sync engine's notifyChange function (breaks circular dep)
  const syncNotifyRef = useRef(null);

  // Core data state — with onChange callbacks for sync
  const [symptoms, setSymptoms] = useLocalStorage(STORAGE_KEY_SYMPTOMS, [],
    (data) => syncNotifyRef.current?.('symptoms', data),
    isApplyingCloudRef
  );
  const [entries, setEntries] = useLocalStorage(STORAGE_KEY_ENTRIES, {},
    (data) => syncNotifyRef.current?.('entries', data),
    isApplyingCloudRef
  );
  const [dailyNotes, setDailyNotes] = useLocalStorage(STORAGE_KEY_NOTES, {},
    (data) => syncNotifyRef.current?.('dailyNotes', data),
    isApplyingCloudRef
  );
  const [trackingMode, setTrackingMode] = useLocalStorage(STORAGE_KEY_MODE, 'ampm',
    (data) => syncNotifyRef.current?.('trackingMode', data),
    isApplyingCloudRef
  );
  const [stackItems, setStackItems] = useLocalStorage(STORAGE_KEY_STACK_ITEMS, [],
    (data) => syncNotifyRef.current?.('stackItems', data),
    isApplyingCloudRef
  );
  const [stackEntries, setStackEntries] = useLocalStorage(STORAGE_KEY_STACK_ENTRIES, {},
    (data) => syncNotifyRef.current?.('stackEntries', data),
    isApplyingCloudRef
  );
  const [pinnedSymptoms, setPinnedSymptoms] = useLocalStorageSet(STORAGE_KEY_PINNED, new Set(),
    (data) => syncNotifyRef.current?.('pinnedSymptoms', data),
    isApplyingCloudRef
  );
  const [inputItems, setInputItems] = useLocalStorage(STORAGE_KEY_INPUT_ITEMS, [],
    (data) => syncNotifyRef.current?.('inputItems', data),
    isApplyingCloudRef
  );
  const [inputEntries, setInputEntries] = useLocalStorage(STORAGE_KEY_INPUT_ENTRIES, {},
    (data) => syncNotifyRef.current?.('inputEntries', data),
    isApplyingCloudRef
  );
  const [meals, setMeals] = useLocalStorage(STORAGE_KEY_MEALS, {},
    (data) => syncNotifyRef.current?.('meals', data),
    isApplyingCloudRef
  );
  const [bloodPressure, setBloodPressure] = useLocalStorage(STORAGE_KEY_BLOOD_PRESSURE, {},
    (data) => syncNotifyRef.current?.('bloodPressure', data),
    isApplyingCloudRef
  );
  // Written only by the Glimpse Health MCP; the app reads them and never edits them, so no onChange.
  const [aiNotes, setAiNotes] = useLocalStorage(STORAGE_KEY_AI_NOTES, {});
  const [copyDays, setCopyDays] = useLocalStorage(STORAGE_KEY_COPY_DAYS, 7);
  const [talkEngine, setTalkEngine] = useLocalStorage(STORAGE_KEY_TALK_ENGINE, 'gemini');
  const [talkShowCost, setTalkShowCost] = useLocalStorage(STORAGE_KEY_TALK_SHOW_COST, true);

  // Normalize legacy bare-string daily notes → { text } records, once, so the
  // sync diff never spreads a bare string (which would corrupt the record).
  // Guarded to only setDailyNotes when something actually changed (no loop).
  const notesNormalizedRef = useRef(false);
  useEffect(() => {
    if (notesNormalizedRef.current) return;
    notesNormalizedRef.current = true;
    setDailyNotes(prev => {
      let changed = false;
      const next = {};
      for (const [k, v] of Object.entries(prev)) {
        if (typeof v === 'string') { next[k] = { text: v }; changed = true; }
        else next[k] = v;
      }
      return changed ? next : prev;
    });
  }, []);

  // Reset the cloud-apply flag AFTER all useLocalStorage effects have run.
  // React guarantees effects run in declaration order within a component,
  // so this fires after every useLocalStorage effect above has checked the flag.
  // This replaces the unreliable timer-based reset (setTimeout/rAF race with
  // React 18's MessageChannel-based effect scheduling).
  useEffect(() => {
    if (isApplyingCloudRef.current) {
      isApplyingCloudRef.current = false;
    }
  });

  // Sync engine — bridges state to Firestore
  const sync = useSyncEngine(
    firebase.user?.uid,
    firebase.firebaseReady,
    {
      symptoms: setSymptoms,
      entries: setEntries,
      dailyNotes: setDailyNotes,
      stackItems: setStackItems,
      stackEntries: setStackEntries,
      pinnedSymptoms: setPinnedSymptoms,
      trackingMode: setTrackingMode,
      inputItems: setInputItems,
      inputEntries: setInputEntries,
      meals: setMeals,
      bloodPressure: setBloodPressure,
      aiNotes: setAiNotes,
    },
    isApplyingCloudRef
  );

  // Wire up the sync notifyChange function so onChange callbacks can reach it
  syncNotifyRef.current = sync.notifyChange;

  // Date state
  const [selectedDate, setSelectedDate] = useState(new Date());
  const lastCurrentDateRef = useRef(null);

  // View state
  const [showCalendar, setShowCalendar] = useState(false);
  const [showInsights, setShowInsights] = useState(false);
  const [showSleep, setShowSleep] = useState(false); // desktop-only Garmin Sleep tab
  const [showPlan, setShowPlan] = useState(false);   // Protocol plan: the Protocol tab's Timeline view on desktop, a full-screen page on the phone
  const [protocolSel, setProtocolSel] = useState(null); // desktop Protocol tab: what the side panel shows, { kind, id } | { planId }
  const [insightsSubtab, setInsightsSubtab] = useState('studio');
  const [showSettings, setShowSettings] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteAt, setNoteAt] = useState(null);                 // the day the note sheet opens on (null = selectedDate)
  const [showNotesList, setShowNotesList] = useState(null);   // phone Notes page: null | 'Home' | 'Manage' (its back link)
  const [showQuickActions, setShowQuickActions] = useState(false);
  const [showRapidEntry, setShowRapidEntry] = useState(false);
  const [showSimpleProtocol, setShowSimpleProtocol] = useState(false);
  const [showManage, setShowManage] = useState(false);   // Home's Manage page: every list, open or +
  const [planNew, setPlanNew] = useState(false);         // the phone Protocol plan opens on its new-change form
  const [pillsAdding, setPillsAdding] = useState(false);   // Pills opens straight on its + sheet (Add > Ad hoc supplement)
  const [showTalkMode, setShowTalkMode] = useState(false);
  const [showVoiceNote, setShowVoiceNote] = useState(false);
  const [showBloodPressure, setShowBloodPressure] = useState(null);   // null | 'entry' | 'history'
  const [showSleepNight, setShowSleepNight] = useState(false); // Sleep page from Home's Sleep tile
  const [talkCost, setTalkCost] = useState(null); // stats of the last conversation, until dismissed
  const [showSymptomGraph, setShowSymptomGraph] = useState(null);
  const [showSupplementGraph, setShowSupplementGraph] = useState(null);
  // Mobile History button: jump to Insights with that symptom selected
  const [insightsFocusSymptom, setInsightsFocusSymptom] = useState(null);
  const openSymptomInInsights = (symptomId) => { setInsightsFocusSymptom(symptomId); setShowInsights(true); };
  useEffect(() => { if (!showInsights) setInsightsFocusSymptom(null); }, [showInsights]);

  // Detect possible data loss at boot — if any snapshot has substantially
  // more items than current localStorage, surface a one-click restore banner.
  const [dataLossSnapshot, setDataLossSnapshot] = useState(() => detectDataShrink(0.7));
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const recoveryFileInputRef = useRef(null);

  // UI state
  const [lastAction, setLastAction] = useState('');
  const [copyToastMessage, setCopyToastMessage] = useState('');
  const [symptomSearch, setSymptomSearch] = useState('');
  const [protocolSearch, setProtocolSearch] = useState('');
  const [navSlot, setNavSlot] = useState(null); // desktop context-bar node the active view portals into
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [insightsWindow, setInsightsWindow] = useState(60);


  // Flash column indicator

  // Manage symptoms/stack/inputs screens
  const [symptomEditMode, setSymptomEditMode] = useState(false);
  const [undoToast, setUndoToast] = useState(null);
  const [protocolEditMode, setProtocolEditMode] = useState(false);
  // One-shot: Home's "Add symptom" / "Add supplement" opens the list in edit mode with its new
  // row's name field already open; the list clears this once it has opened the row.
  const [addFlow, setAddFlow] = useState(null);     // 'supplement' | 'symptom' | 'factor' | 'any' (asks which) | null: the step-by-step add
  const [protocolTab, setProtocolTab] = useState('s'); // Supplements list: 's' supplements | 'f' habits
  const [symptomView, setSymptomView] = useState('symptoms'); // Tracking list: 'symptoms' | 'wellbeing'
  // Phone Tracking list in AM/PM mode shows one period at a time, starting on the current time of day
  const [symptomPeriod, setSymptomPeriod] = useState('all'); // phone Edit symptoms: All (default) | AM | PM
  const [checkinBlocks, setCheckinBlocks] = useLocalStorage(CHECKIN_BLOCKS_KEY, {}); // this device only
  const [savedTracks, setSavedTracks] = useLocalStorage(TRACKS_KEY, null); // what the welcome asked them to track; none = everything
  const tracks = tracksOf(savedTracks);
  const startTracking = (id) => { const r = addTrack(savedTracks, id, checkinBlocks); setSavedTracks(r.tracks); setCheckinBlocks(r.blocks); };
  const [itemPage, setItemPage] = useState(null);   // { kind, id }: one item's full-screen settings

  // Desktop mode
  const isDesktop = useDesktopMode();

  // Home is mobile-only. Rotating a tablet or widening a browser must not strand the user on a
  // screen desktop does not render. useLayoutEffect so a desktop cold load never paints a frame
  // with SymptomRows showing while DesktopToolbar still highlights Protocol.
  useLayoutEffect(() => {
    if (isDesktop && appMode === 'home') setAppMode('symptoms');
  }, [isDesktop, appMode]);

  // Home shows no date stepper, so it always means today: arriving on it from a day the user had
  // stepped back to on another tab snaps the date forward rather than logging to a hidden day.
  const onHome = !isDesktop && appMode === 'home' && !showInsights;

  // Every mobile screen shares one bottom bar (DayBar): Home on the left, days, and the
  // Simple/Advanced switch on the right. Home and the switch are instant: no animation between
  // a list and its simple screen, so flipping back and forth feels like one page.
  // Where the phone list was opened from: 'checkin' / 'pills' (their pencil), 'manage', or null (Home).
  // The list's Done goes back there.
  const [listFrom, setListFrom] = useState(null);
  const openFromHome = (mode) => { setListFrom(null); setAppMode(mode); setShowInsights(false); };
  const [instantOpen, setInstantOpen] = useState(false);   // the simple screen came from the switch
  const goHome = () => {
    setShowRapidEntry(false);
    setShowSimpleProtocol(false);
    setPillsAdding(false);
    setShowBloodPressure(null);
    setShowQuickActions(false);
    setShowInsights(false);
    setAppMode('home');
  };
  useEffect(() => { if (!showRapidEntry && !showSimpleProtocol) setInstantOpen(false); }, [showRapidEntry, showSimpleProtocol]);
  // Every phone page has a "‹ Home" back link at the top (NavBar). It goes back where the page was
  // opened from: a list to the check-in / Pills pencil or Manage, else Home; Pills (ad hoc) and
  // Blood pressure opened from Manage go back to Manage.
  const backToManage = () => { goHome(); setShowManage(true); };
  const listBack = listFrom === 'checkin' ? { label: 'Check-in', go: () => { setInstantOpen(true); setShowRapidEntry(true); } }
    : listFrom === 'pills' ? { label: 'Pills', go: () => { setInstantOpen(true); setShowSimpleProtocol(true); } }
    : listFrom === 'manage' ? { label: 'Manage', go: backToManage }
    : { label: 'Home', go: goHome };
  const [overFromManage, setOverFromManage] = useState(false);
  useEffect(() => { if (!showSimpleProtocol && !showBloodPressure) setOverFromManage(false); }, [showSimpleProtocol, showBloodPressure]);
  const overBack = overFromManage ? { label: 'Manage', go: backToManage } : { label: 'Home', go: goHome };
  // Settings and the plan open over a page; their back link names it
  const underLabel = showInsights ? 'Progress' : appMode === 'home' ? 'Home'
    : appMode === 'stack' ? (protocolTab === 'f' ? 'Habits' : 'Supplements')
    : (symptomView === 'wellbeing' ? 'Wellbeing' : 'Symptoms');
  const [planFromManage, setPlanFromManage] = useState(false);
  const toList = (mode) => { setListFrom(showRapidEntry ? 'checkin' : showSimpleProtocol ? 'pills' : null); setShowRapidEntry(false); setShowSimpleProtocol(false); setAppMode(mode); setShowInsights(false); };
  useEffect(() => {
    // The simple screens over Home have their own week strip; closing them snaps back to today.
    if (onHome && !showRapidEntry && !showSimpleProtocol && getDateKey(selectedDate) !== getDateKey(new Date())) setSelectedDate(new Date());
  }, [onHome, selectedDate, showRapidEntry, showSimpleProtocol]);

  const garminSync = useGarminSync(firebase.user);
  // Keeps the local Garmin cache current on every device for Copy for AI / CSV / backup
  const protocolPlan = useProtocolPlan(firebase.user);
  // A plan change that didn't reach the cloud says so wherever Nate is (it used to show only on the plan page)
  useEffect(() => {
    if (protocolPlan.error?.startsWith('couldn’t save')) setUndoToast({ message: `Couldn’t save${protocolPlan.error.slice('couldn’t save'.length)}. Check you’re signed in.` });
  }, [protocolPlan.error]);
  const planTodayKey = getDateKey(new Date());
  const planHint = useMemo(() => {
    const g = groupItems(protocolPlan.items, planTodayKey);
    return g.upcoming.length ? `${g.upcoming.length} upcoming` : g.active.length ? `${g.active.length} active` : undefined;
  }, [protocolPlan.items, planTodayKey]);
  const { days: garminSleepDays, error: garminSleepError } = useGarminSleep(GARMIN_SYNC_ENABLED ? firebase.user : null);
  // The Sleep tab exists only once Garmin nights have synced to this account
  const sleepAvailable = GARMIN_SYNC_ENABLED && garminSleepDays.length > 0;

  // Refs
  const justLoggedRef = useRef(false);

  // Deferred entries: during rapid-fire entry, React defers re-renders of
  // components that use this value, keeping keyboard logging responsive.
  // Heavy components (SymptomRows, ProtocolRows, Insights, health score,
  // tab badges) use deferredEntries instead of entries.
  const deferredEntries = useDeferredValue(entries);
  const deferredStackEntries = useDeferredValue(stackEntries);

  // URL action shortcut: handles ?action=push or ?action=pull-merge so a
  // recovery can be a single bookmark/click instead of navigating Settings.
  // Runs once when the engine is ready.
  const urlActionRanRef = useRef(false);
  useEffect(() => {
    if (urlActionRanRef.current || !sync.isReady) return;
    const params = new URLSearchParams(window.location.search);
    const action = params.get('action');
    if (!action) return;
    urlActionRanRef.current = true;

    const clearAction = () => {
      const url = new URL(window.location.href);
      url.searchParams.delete('action');
      window.history.replaceState({}, '', url.toString());
    };

    (async () => {
      if (action === 'push') {
        if (!confirm('Push this device\'s local data to cloud now? (Overwrites cloud with what this device has.)')) {
          clearAction();
          return;
        }
        await sync.forcePush({
          symptoms, entries, dailyNotes, stackItems, stackEntries,
          pinnedSymptoms: [...pinnedSymptoms], trackingMode, inputItems, inputEntries, meals, bloodPressure,
        });
        alert('Push complete. Cloud now has this device\'s data.');
        clearAction();
      } else if (action === 'pull-merge') {
        const result = await sync.forcePull({ destructive: false });
        if (result) {
          const total = Object.values(result.summary).reduce((a, b) => a + b, 0);
          alert(`Merge complete. Cloud had ${total} items; merged with local (snapshot saved as ${result.snapshotId}).`);
        } else {
          alert('Pull failed — see console.');
        }
        clearAction();
      } else if (action === 'load-backup') {
        // Show a dedicated recovery modal with a giant tappable button — iOS
        // Safari blocks programmatic file-picker clicks, so we MUST wait for
        // a direct user gesture.
        setShowRecoveryModal(true);
        clearAction();
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync.isReady]);

  // Reset scroll when switching views
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [appMode]);

  // Derived values
  const timePeriods = trackingModes[trackingMode].periods;
  // Opening the Tracking list starts it on the current time of day again
  // (the Home Symptoms button asks for AM or PM by time of day instead).
  const periodOnOpen = useRef(null);
  useEffect(() => { if (appMode === 'symptoms') { setSymptomPeriod(periodOnOpen.current || 'all'); periodOnOpen.current = null; } }, [appMode]);

  // Soft-deleted items stay in state (and sync) until purged, but nothing renders them
  const liveSymptoms = useMemo(() => liveItems(symptoms), [symptoms]);
  const liveStackItems = useMemo(() => liveItems(stackItems), [stackItems]);
  const liveInputItems = useMemo(() => liveItems(inputItems), [inputItems]);
  // Home's stat tiles. Only computed while Home is on screen; the week of health scores is the
  // costly part.
  const homeStats = useMemo(() => (appMode !== 'home' ? null : {
    supplements: supplementsTaken(liveStackItems, deferredStackEntries, selectedDate),
    factors: factorsLogged(liveInputItems, inputEntries, selectedDate),
    health: healthTrend(liveSymptoms, deferredEntries, trackingMode, selectedDate),
    sleep: lastSleep(garminSleepDays),
    sleepError: garminSleepError ? 'couldn’t update' : !firebase.user ? 'signed out' : null,
    bp: bpTrend(bloodPressure),
    // The last 60 days behind Home's numbers: the chart shows the last 30, and a 30-day average
    // is compared with the 30 before.
    trends: {
      tracking: healthMonth(liveSymptoms, deferredEntries, trackingMode, selectedDate, 60),
      protocol: protocolMonth(liveStackItems, deferredStackEntries, selectedDate),
      sleep: sleepMonth(garminSleepDays, selectedDate, 60),
      wellbeing: wellbeingMonth(liveSymptoms, deferredEntries, trackingMode, selectedDate, 60),
    },
    // Which of those 30 days were in a flare, for the red under Home's health chart.
    flares: flareMonth(flarePeriods(dailyNotes), selectedDate),
  }), [appMode, liveStackItems, deferredStackEntries, liveInputItems, inputEntries, liveSymptoms, deferredEntries, trackingMode, selectedDate, garminSleepDays, garminSleepError, firebase.user, bloodPressure, dailyNotes]);

  // Today's rings on Home's Check-in and Pills buttons: rated out of due for each check-in half,
  // and taken out of due on the Pills list (same rule as the Pills screen).
  const todayKey = getDateKey(new Date());
  const homeProgress = useMemo(() => {
    if (appMode !== 'home') return null;
    const now = new Date();
    const live = liveSymptoms.filter((x) => x.active);
    const checkin = Object.fromEntries((timePeriods || []).map((p) => [p.id, trackingDayCount(live, entries, [p], now)]));
    const { dateKey, due } = pillsFor(liveStackItems, stackEntries, now);
    return { checkin, pills: { n: due.filter((i) => stackEntries?.[`${dateKey}-${i.id}`]).length, all: due.length } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appMode, liveSymptoms, entries, timePeriods, liveStackItems, stackEntries, todayKey]);

  // First-week guide (utils/guide.js, phone only): a welcome on first open, then Getting started
  // on Home for a week. Anyone with data from before today, signed in, or with lists already never sees it.
  const guide = useGuide();
  const guideMaps = [entries, stackEntries, inputEntries, dailyNotes];
  useEffect(() => {
    if (isDesktop || firebase.authLoading) return;
    const s = firstLook({
      signedIn: !!firebase.user,
      history: hasHistory(guideMaps),
      hasLists: liveStackItems.length > 0 || liveSymptoms.some((x) => !isWellbeing(x)),
    });
    if (shouldSwitchOff(s, guideMaps)) saveGuide({ ...s, off: true });
  }, [isDesktop, firebase.authLoading, firebase.user, entries, stackEntries, inputEntries, dailyNotes]); // eslint-disable-line react-hooks/exhaustive-deps
  const homeGuide = !isDesktop && appMode === 'home' && guideActive(guide) ? {
    state: guide,
    onHide: () => saveGuide({ ...guide, hidden: true }),
    steps: [
      tracks.symptoms && { id: 'symptoms', title: 'Add your symptoms', sub: 'What you want to track, like headache or bloating.',
        done: liveSymptoms.some((x) => !isWellbeing(x)), onClick: () => setAddFlow('symptom') },
      tracks.supplements && { id: 'supplements', title: 'Add what you take', sub: 'Supplements or medicines. They show up in Pills.',
        done: liveStackItems.some((x) => x.active !== false), onClick: () => setAddFlow('supplement') },
      tracks.habits && { id: 'habits', title: 'Add a habit', sub: 'Something you do, like a walk or an early night.',
        done: liveInputItems.some((x) => x.active !== false), onClick: () => setAddFlow('factor') },
      (tracks.symptoms || tracks.wellbeing || tracks.habits) && { id: 'checkin', title: 'Do your first check-in', sub: 'Rate each one from 0 to 5. About a minute.',
        done: Object.keys(entries).length > 0 || Object.keys(inputEntries).length > 0, onClick: push(() => setShowRapidEntry(true)) },
      tracks.supplements && { id: 'pills', title: 'Tick off today\u2019s pills', sub: 'Tap the circle when you take one.',
        done: Object.keys(stackEntries).length > 0, onClick: push(() => setShowSimpleProtocol(true)) },
      { id: 'sync', title: 'Sign in to back up', sub: 'Keeps your log safe and in step on phone and computer.',
        done: !!firebase.user, onClick: push(() => setShowSettings(true)) },
    ].filter(Boolean),
  } : null;

  // Home's Flare shortcut: on while the latest flare answer in the notes says so, with the day the
  // flare began (the start of the ongoing period, not the latest "still in a flare" line). End
  // adds a line to today's note.
  const flare = useMemo(() => {
    if (appMode !== 'home') return null;
    const on = currentFlare(dailyNotes);
    if (!on) return null;
    const run = flarePeriods(dailyNotes).filter((p) => p.ongoing).pop();
    return { since: run?.start ?? on.since };
  }, [appMode, dailyNotes]);
  const addTodayLine = useCallback((line) => {
    const dateKey = getDateKey(new Date());
    setDailyNotes((prev) => {
      const existing = noteText(prev[dateKey]);
      return { ...prev, [dateKey]: { text: existing ? `${existing}\n${line}` : line } };
    });
    haptic('light');
  }, [setDailyNotes]);
  const endFlare = useCallback(() => addTodayLine(FLARE_ENDED), [addTodayLine]);
  // The flare pattern learned from the person's own answers, for Home's Flare bar and pattern sheet
  const flareModel = useMemo(
    () => (appMode === 'home' ? learnFlarePattern(liveSymptoms, entries, dailyNotes, new Date()) : null),
    [appMode, liveSymptoms, entries, dailyNotes],
  );
  // Always / never count an item in the pattern (null = let it learn); stored on the item, so it syncs
  const setFlareSign = useCallback((id, sign) => {
    setSymptoms((prev) => prev.map((s) => {
      if (s.id !== id) return s;
      const { flareSign: _old, ...rest } = s; // eslint-disable-line no-unused-vars
      return sign ? { ...rest, flareSign: sign } : rest;
    }));
  }, [setSymptoms]);
  // Start on the Flare shortcut: explains, asks what contributed, then writes the same line the flare question does
  const [flareStart, setFlareStart] = useState(false);
  const [flarePattern, setFlarePattern] = useState(false); // Home's flare pattern sheet

  // Protocol plan → the lists. "Add to my list" creates (or re-shows) the supplement or factor and
  // links it to the plan item; when the item ends, "hide it" hides that linked definition.
  const addPlanToList = useCallback((item, existing, { silent = false } = {}) => {
    const asFactor = item.kind === 'food' || item.kind === 'intervention';
    const setList = asFactor ? setInputItems : setStackItems;
    const applyPatch = asFactor ? applyInputPatch : applySupplementPatch;
    if (existing) {
      if (existing.active === false) setList((prev) => prev.map((i) => (i.id === existing.id ? applyPatch(i, { active: true }) : i)));
      protocolPlan.link(item.itemId, { kind: asFactor ? 'factor' : 'supplement', id: existing.id });
      if (!silent) { setCopyToastMessage(`✓ ${existing.name} is on your list`); setTimeout(() => setCopyToastMessage(''), 2500); }
      return;
    }
    const list = asFactor ? inputItems : stackItems;
    let id = makeId(item.name);
    while (list.some((i) => i.id === id)) id = `${id}-2`;
    const order = list.reduce((m, i) => Math.max(m, i.order ?? 0), 0) + 1;
    const def = asFactor ? inputItemFrom(item, id, order) : stackItemFrom(item, id, order, planTodayKey);
    def.history = [createHistoryEntry(def)];
    setList((prev) => [...prev, def]);
    protocolPlan.link(item.itemId, { kind: asFactor ? 'factor' : 'supplement', id });
    if (!silent) { setCopyToastMessage(`✓ Added ${item.name}`); setTimeout(() => setCopyToastMessage(''), 2500); }
  }, [inputItems, stackItems, protocolPlan, planTodayKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Diet phases (food plan items without a dose) used to be added as daily habits. Hide any that
  // were, once per plan item (ack.phase), so bringing one back by hand sticks.
  useEffect(() => {
    for (const item of protocolPlan.items || []) {
      if (!isPhase(item) || item.ack?.phase || item.linked?.kind !== 'factor') continue;
      const def = inputItems.find((d) => d.id === item.linked.id);
      if (!def) continue;
      if (def.active !== false) setInputItems((prev) => prev.map((i) => (i.id === def.id ? applyInputPatch(i, { active: false }) : i)));
      protocolPlan.ack(item.itemId, 'phase');
    }
  }, [protocolPlan.items, inputItems]); // eslint-disable-line react-hooks/exhaustive-deps

  const hidePlanLinked = useCallback((item, { silent = false } = {}) => {
    const linked = item.linked;
    if (!linked?.id) return;
    const asFactor = linked.kind === 'factor';
    const applyPatch = asFactor ? applyInputPatch : applySupplementPatch;
    (asFactor ? setInputItems : setStackItems)((prev) => prev.map((i) => (i.id === linked.id ? applyPatch(i, { active: false }) : i)));
    if (!silent) { setCopyToastMessage(`Removed ${item.name} · history kept`); setTimeout(() => setCopyToastMessage(''), 2500); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- One protocol (desktop): the Today checklist and the Timeline share a selection and one editor ----
  const planView = useMemo(() => planItemsView(protocolPlan.items, stackItems, planTodayKey), [protocolPlan.items, stackItems, planTodayKey]);
  const protocolTarget = useMemo(
    () => resolveSelection(protocolSel, { stackItems: liveStackItems, inputItems: liveInputItems, view: planView, todayKey: planTodayKey }),
    [protocolSel, liveStackItems, liveInputItems, planView, planTodayKey],
  );
  const planTags = useMemo(() => {
    const tags = new Map();
    for (const p of planView) {
      if (!p.linked?.id || phaseOf(p, planTodayKey) === 'ended') continue;
      const tag = planTag(p);
      if (tag) tags.set(`${p.linked.kind}:${p.linked.id}`, tag);
    }
    return tags;
  }, [planView, planTodayKey]);
  const planUpcoming = useMemo(
    () => planView.filter((p) => p.kind !== 'test' && phaseOf(p, planTodayKey) === 'upcoming').sort((a, b) => (a.startDate || '9').localeCompare(b.startDate || '9')),
    [planView, planTodayKey],
  );
  const setDefActive = (kind, id, active) => (kind === 'factor' ? setInputItems : setStackItems)((prev) =>
    prev.map((i) => (i.id === id && (i.active !== false) !== active ? (kind === 'factor' ? applyInputPatch : applySupplementPatch)(i, { active }) : i)));
  const defOfPlan = (item) => (item.linked?.id ? (item.linked.kind === 'factor' ? liveInputItems : liveStackItems).find((d) => d.id === item.linked.id) || null : null);
  const targetOfPlan = (item) => { const def = defOfPlan(item); return { def, kind: def ? item.linked.kind : null, plan: item }; };

  // Edit a plan item from the panel or by dragging its bar. The checklist follows the dates: a start
  // moved into the future takes the item off today's list until then (its start card brings it back);
  // a start moved to today or earlier puts it on.
  const editPlanItem = (item, fields) => {
    protocolPlan.editItem(item, fields);
    // Only a start that actually moved changes the list (the phone form sends every field)
    if (!('startDate' in fields) || fields.startDate === item.startDate || !item.linked?.id || item.status === 'ended') return;
    const end = 'endDate' in fields ? fields.endDate : item.endDate;
    if (fields.startDate > planTodayKey) {
      // A supplement stays on the list with its schedule starting then (the effect below), so it leaves
      // Pills today and comes back by itself. A habit has no schedule: hidden until its start card.
      if (item.linked.kind === 'factor') setDefActive('factor', item.linked.id, false);
      protocolPlan.unack(item.itemId, 'start');
    } else if (!end || end >= planTodayKey) {
      setDefActive(item.linked.kind, item.linked.id, true);
    }
  };
  // The one Edit page for a supplement, habit or symptom, from its list or from the Protocol plan
  const renderItemPage = () => (
        <ItemPage
          kind={itemPage.kind}
          id={itemPage.id}
          stackItems={stackItems}
          setStackItems={setStackItems}
          stackEntries={stackEntries}
          symptoms={symptoms}
          setSymptoms={setSymptoms}
          entries={entries}
          timePeriods={timePeriods}
          inputItems={inputItems}
          setInputItems={setInputItems}
          inputEntries={inputEntries}
          plan={(() => { const p = (itemPage.kind === 'supplement' || itemPage.kind === 'factor') && planForDef(planView, itemPage.kind, itemPage.id, planTodayKey, { includeEnded: true }); return p || null; })()}
          onEditPlan={editPlanItem}
          onClearPlan={(plan) => { protocolPlan.removeItem(plan); setLastAction('Plan dates cleared'); }}
          onHide={(item) => removeItem(itemPage.kind, item)}
          onDelete={(item) => softDeleteItem(itemPage.kind, item)}
          setLastAction={setLastAction}
          order={itemPage.order}
          onStep={(next) => setItemPage((p) => ({ ...p, id: next }))}
          backLabel={isDesktop ? undefined : itemPage.fromPlan ? 'Plan' : itemPage.kind === 'supplement' ? 'Supplements' : itemPage.kind === 'factor' ? FACTORS_LABEL : symptomView === 'wellbeing' ? 'Wellbeing' : 'Symptoms'}
          onClose={() => setItemPage(null)}
        />
  );
  // Plan start dates → the linked supplements' schedules, from every path that can move a date
  useEffect(() => {
    if (firebase.user && !sync.isReady) return;
    relinks(stackItems, protocolPlan.items).forEach(({ itemId, linked }) => protocolPlan.link(itemId, linked));
    const fixes = scheduleFixes(stackItems, protocolPlan.items, planTodayKey);
    // Planned dose changes: on a step's day the supplement's usual dose becomes the new one
    const doses = doseFixes(stackItems, protocolPlan.items, planTodayKey);
    if (!fixes.length && !doses.length) return;
    const byId = new Map(fixes.map((f) => [f.id, { schedule: f.schedule }]));
    for (const d of doses) byId.set(d.id, { ...(byId.get(d.id) || {}), ...d.fix });
    setStackItems((prev) => prev.map((i) => (byId.has(i.id) ? applySupplementPatch(i, byId.get(i.id)) : i)));
    // Today's entry copied over from yesterday at the old dose takes the new one
    if (doses.length) setStackEntries((prev) => {
      let next = prev;
      for (const { id, fix } of doses) {
        const key = `${planTodayKey}-${id}`;
        const e = prev[key];
        if (e && isAutoTaken(e) && fix.doseWas !== null && Number(e.dose) === Number(fix.doseWas)) next = { ...next, [key]: { ...e, dose: fix.defaultDose } };
      }
      return next;
    });
  }, [protocolPlan.items, stackItems, planTodayKey, sync.isReady]); // eslint-disable-line react-hooks/exhaustive-deps
  // Stop it today: ended on the plan (with why and what was noticed), off the checklist, history kept
  const endProtocolItem = ({ def, kind, plan }, { endReason = '', outcome = '' } = {}) => {
    if (plan) {
      const data = { endedOn: planTodayKey, endReason, outcome };
      if (plan.fromList) protocolPlan.editItem(plan, { status: 'ended', ...data }); else protocolPlan.endItem(plan.itemId, data);
      protocolPlan.ack(plan.itemId, 'end'); // he ended it himself: no "time to stop" card
    }
    if (def) setDefActive(kind, def.id, false);
    setLastAction(`${def?.name || plan.name} ${plan ? 'ended' : 'removed'} · history kept`);
  };
  const removeProtocolItem = ({ def, kind, plan }) => {
    if (!plan) return;
    const wasActive = def && def.active !== false;
    protocolPlan.removeItem(plan);
    if (wasActive) setDefActive(kind, def.id, false);
    setProtocolSel(null);
    setUndoToast({
      message: `Removed ${def?.name || plan.name}`,
      onUndo: () => { protocolPlan.restoreItem(plan.itemId); if (wasActive) setDefActive(kind, def.id, true); },
    });
  };
  const restoreProtocolItem = ({ def, kind }) => { if (def) { setDefActive(kind, def.id, true); setLastAction(`Restored ${def.name}`); } };
  // "+ Add to the plan": something starting today or earlier goes straight onto the checklist
  const createPlanItem = (data) => {
    const itemId = protocolPlan.saveOwnItem(data);
    if (data.kind !== 'test' && !isPhase(data) && data.startDate <= planTodayKey && (!data.endDate || data.endDate >= planTodayKey)) {
      const asFactor = data.kind === 'food' || data.kind === 'intervention';
      addPlanToList({ ...data, itemId }, findByName(asFactor ? inputItems : stackItems, data.name) || undefined, { silent: true });
      protocolPlan.ack(itemId, 'start');
    }
    return itemId;
  };
  // Hide on something that's on the plan asks first (PlanHideSheet): Delay start or Stop it.
  // Returns true when it took over; anything not on the plan just hides.
  const [planHide, setPlanHide] = useState(null); // { kind, def, plan }
  const askPlanHide = (item, kind = 'supplement') => {
    if (kind !== 'supplement' && kind !== 'factor') return false;
    const plan = planForDef(planView, kind, item.id, planTodayKey);
    if (!plan || plan.fromList || plan.kind === 'test') return false;
    setPlanHide({ kind, def: item, plan });
    return true;
  };
  const planHideSheet = planHide && (
    <PlanHideSheet
      name={planHide.def.name}
      todayKey={planTodayKey}
      upcoming={phaseOf(planHide.plan, planTodayKey) === 'upcoming'}
      onCancel={() => setPlanHide(null)}
      onCancelPlan={() => { removeProtocolItem({ def: planHide.def, kind: planHide.kind, plan: planHide.plan }); setPlanHide(null); }}
      onDelay={(startDate) => {
        editPlanItem(planHide.plan, moveStart(planHide.plan, startDate));
        setLastAction(`${planHide.def.name} ${phaseOf(planHide.plan, planTodayKey) === 'upcoming' ? 'starts' : 'back'} ${new Date(`${startDate}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`);
        setPlanHide(null);
      }}
      onStop={() => { endProtocolItem({ def: planHide.def, kind: planHide.kind, plan: planHide.plan }); setPlanHide(null); }}
    />
  );
  const protocolPanel = protocolTarget && (
    <ItemPanel
      {...protocolTarget}
      todayKey={planTodayKey}
      dateKey={getDateKey(selectedDate)}
      setStackItems={setStackItems}
      setInputItems={setInputItems}
      setStackEntries={setStackEntries}
      onEditPlan={editPlanItem}
      onEnd={(t, data) => (t.plan || !t.def ? endProtocolItem(t, data) : (removeItem(t.kind, t.def), setProtocolSel(null)))}
      onRemove={removeProtocolItem}
      onRestore={restoreProtocolItem}
      onDelete={(item, kind) => { softDeleteItem(kind, item); setProtocolSel(null); }}
      onClose={() => setProtocolSel(null)}
      setLastAction={setLastAction}
    />
  );

  const activeSymptoms = useMemo(() => {
    let active = liveSymptoms.filter(s => s.active);
    if (symptomSearch.trim()) {
      const search = symptomSearch.toLowerCase();
      active = active.filter(s => s.name.toLowerCase().includes(search));
    }
    // Symptoms first, then wellbeing signals: one list for the tab, check-in and talk mode
    return active.sort((a, b) => {
      if (isWellbeing(a) !== isWellbeing(b)) return isWellbeing(a) ? 1 : -1;
      const aPinned = pinnedSymptoms.has(a.id);
      const bPinned = pinnedSymptoms.has(b.id);
      if (aPinned && !bPinned) return -1;
      if (!aPinned && bPinned) return 1;
      return (a.order || 0) - (b.order || 0);
    });
  }, [liveSymptoms, symptomSearch, pinnedSymptoms]);

  // Check for date changes (midnight) - uses local time
  useEffect(() => {
    const currentDateKey = getDateKey(new Date());
    if (lastCurrentDateRef.current !== null && lastCurrentDateRef.current !== currentDateKey) {
      const selectedDateKey = getDateKey(selectedDate);
      if (selectedDateKey === lastCurrentDateRef.current) {
        lastCurrentDateRef.current = currentDateKey;
        setSelectedDate(new Date());
      } else {
        lastCurrentDateRef.current = currentDateKey;
      }
    } else if (lastCurrentDateRef.current === null) {
      lastCurrentDateRef.current = currentDateKey;
    }
  });

  // Auto-clear lastAction
  useEffect(() => {
    if (lastAction) {
      const timer = setTimeout(() => setLastAction(''), 3000);
      return () => clearTimeout(timer);
    }
  }, [lastAction]);

  // Auto-prefill today's stack from yesterday's checked entries, and today's repeating factors.
  // Uses refs to read latest data without causing re-triggers, and re-runs
  // when sync becomes ready (so cloud data is included).
  const stackEntriesRef = useRef(stackEntries);
  stackEntriesRef.current = stackEntries;
  const stackItemsRef = useRef(stackItems);
  stackItemsRef.current = stackItems;
  const inputEntriesRef = useRef(inputEntries);
  inputEntriesRef.current = inputEntries;
  const inputItemsRef = useRef(inputItems);
  inputItemsRef.current = inputItems;
  const prefillRanRef = useRef(false);
  useEffect(() => {
    // Wait for sync engine to be ready before prefilling (prevents pushing stale data)
    if (firebase.user && !sync.isReady) return;
    // Only run once per app session (after sync is ready)
    if (prefillRanRef.current) return;
    prefillRanRef.current = true;

    const todayKey = getDateKey(new Date());
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = getDateKey(yesterday);

    // Prefill stack entries (per-item, skipping items that already have today's entry)
    const currentStackEntries = stackEntriesRef.current;
    const currentStackItems = stackItemsRef.current;
    const yesterdayStackEntries = Object.entries(currentStackEntries).filter(([key]) => key.startsWith(yesterdayKey));
    if (yesterdayStackEntries.length > 0) {
      setStackEntries(prev => {
        const newEntries = { ...prev };
        let changed = false;
        yesterdayStackEntries.forEach(([key, entry]) => {
          const itemId = key.substring(yesterdayKey.length + 1);
          const todayEntryKey = `${todayKey}-${itemId}`;
          if (newEntries[todayEntryKey]) return; // already has today's entry
          const item = currentStackItems.find(i => i.id === itemId);
          if (item && item.active && isScheduledForDate(item.schedule, new Date())) {
            newEntries[todayEntryKey] = {
              date: todayKey,
              itemId,
              dose: carriedDose(item, entry.dose, yesterdayKey, todayKey),
              taken: true,
            };
            changed = true;
          }
        });
        return changed ? newEntries : prev;
      });
    }

    // Other factors: only those set to repeat carry a "Yes" over. The rest are never prefilled, since a
    // copied answer reads as answered and Rapid entry would skip asking (and a copied "No" became "Yes ×1").
    const repeated = repeatedEntries(inputItemsRef.current, inputEntriesRef.current, yesterdayKey, todayKey);
    if (Object.keys(repeated).length > 0) {
      setInputEntries((prev) => {
        const add = Object.fromEntries(Object.entries(repeated).filter(([k]) => !prev[k]));
        return Object.keys(add).length ? { ...prev, ...add } : prev;
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebase.user, sync.isReady]);

  const dismissUndoToast = useCallback(() => setUndoToast(null), []);

  // Notes page: swipe Delete removes that day's note; Undo puts it back. A flare answer in it goes
  // too (flare history is read from those lines), so the toast says so.
  const deleteDayNote = (key) => {
    const old = dailyNotes[key];
    if (!old) return;
    setDailyNotes((prev) => { const { [key]: _gone, ...rest } = prev; return rest; });
    haptic('medium');
    setUndoToast({
      message: noteText(old).includes('Flare check:') ? 'Note and flare answer deleted' : 'Note deleted',
      onUndo: () => setDailyNotes((prev) => (prev[key] ? prev : { ...prev, [key]: { text: noteText(old) } })),
    });
  };

  // List keyboard entry is live only when nothing is layered over the list
  const listKeyboardEnabled = !showSettings && !showCalendar && !showExport && !showNoteModal
    && !showSymptomGraph && !showSupplementGraph && !showInsights && !showPlan;

  // Clear every symptom entry for the selected day; undoable from the toast
  const clearSymptomDay = () => {
    const { next, removed } = clearDay(entries, getDateKey(selectedDate));
    const count = Object.keys(removed).length;
    if (count === 0) return;
    setEntries(next);
    haptic('medium');
    setUndoToast({
      message: `Cleared ${count} ${count === 1 ? 'entry' : 'entries'} for ${formatDate(selectedDate)}`,
      onUndo: () => setEntries(prev => ({ ...removed, ...prev })),
    });
  };

  // Soft delete (90-day retention). kind: 'symptom' | 'supplement' | 'factor'
  const DOMAIN = {
    symptom: { setItems: setSymptoms, setEntries, idField: 'symptomId' },
    supplement: { setItems: setStackItems, setEntries: setStackEntries, idField: 'itemId' },
    factor: { setItems: setInputItems, setEntries: setInputEntries, idField: 'inputId' },
  };

  // Delete for good: only offered on items already removed. Soft delete, purged with its entries in 90 days.
  const softDeleteItem = (kind, item) => {
    const { setItems, idField } = DOMAIN[kind];
    const n = countEntriesFor(entryMapOf(kind), item.id, idField);
    setItems(prev => prev.map(i => (i.id === item.id ? markDeleted(i) : i)));
    setUndoToast({
      message: `Deleted ${item.name}`,
      detail: n ? `Its ${n} ${n === 1 ? 'entry is' : 'entries are'} erased in 90 days.` : undefined,
      onUndo: () => setItems(prev => prev.map(i => (i.id === item.id ? { ...i, deletedAt: null, active: item.active } : i))),
    });
  };

  // Remove: off the lists and check-in, history kept (active:false), back any time from Removed.
  // On the plan it asks first. Nothing logged yet: deleted outright, so typos don't pile up under Removed.
  const entryMapOf = (kind) => (kind === 'symptom' ? entries : kind === 'factor' ? inputEntries : stackEntries);
  const removeItem = (kind, item) => {
    if (askPlanHide(item, kind)) return 'ask';
    const { setItems, idField } = DOMAIN[kind];
    const fresh = countEntriesFor(entryMapOf(kind), item.id, idField) === 0;
    const patch = kind === 'symptom' ? applySymptomPatch : kind === 'factor' ? applyInputPatch : applySupplementPatch;
    setItems(prev => prev.map(i => (i.id !== item.id ? i : fresh ? markDeleted(i) : patch(i, { active: false }))));
    haptic('light');
    setUndoToast({
      message: fresh ? `Removed ${item.name}` : `Removed ${item.name} · history kept`,
      onUndo: () => setItems(prev => prev.map(i => (i.id !== item.id ? i : fresh ? { ...i, deletedAt: null, active: true } : patch(i, { active: true })))),
    });
    return true;
  };

  // Manage > Removed: a deleted item is undeleted, a removed one shown again.
  const bringBackItem = (kind, item) => {
    if (isDeleted(item)) return restoreDeletedItem(kind, item);
    const patch = kind === 'symptom' ? applySymptomPatch : kind === 'factor' ? applyInputPatch : applySupplementPatch;
    DOMAIN[kind].setItems(prev => prev.map(i => (i.id === item.id ? patch(i, { active: true }) : i)));
    setLastAction(`Restored ${item.name}`);
  };

  const restoreDeletedItem = (kind, item) => {
    DOMAIN[kind].setItems(prev => prev.map(i => (i.id === item.id ? restoreDeleted(i) : i)));
    setLastAction(`Restored ${item.name}`);
  };

  const purgeItems = (kind, ids) => {
    if (ids.length === 0) return;
    const { setItems, setEntries: setDomainEntries, idField } = DOMAIN[kind];
    setItems(prev => prev.filter(i => !ids.includes(i.id)));
    setDomainEntries(prev => removeEntriesFor(prev, ids, idField));
  };

  const purgeItemNow = (kind, item) => {
    purgeItems(kind, [item.id]);
    setLastAction(`Deleted ${item.name} permanently`);
  };

  // Purge anything past retention once state is settled: signed-out, or signed-in with sync hydrated.
  // Never while auth is still resolving, so a half-loaded cache can't drive deletes.
  const purgeRanRef = useRef(false);
  useEffect(() => {
    if (purgeRanRef.current || firebase.authLoading) return;
    if (firebase.user && !sync.isReady) return;
    purgeRanRef.current = true;
    purgeItems('symptom', symptoms.filter(i => isExpired(i)).map(i => i.id));
    purgeItems('supplement', stackItems.filter(i => isExpired(i)).map(i => i.id));
    purgeItems('factor', inputItems.filter(i => isExpired(i)).map(i => i.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebase.authLoading, firebase.user, sync.isReady]);

  // Starter wellbeing signals, added once per account after state has settled (same gate as the purge)
  const wellbeingSeedRef = useRef(false);
  useEffect(() => {
    if (wellbeingSeedRef.current || firebase.authLoading) return;
    if (firebase.user && !sync.isReady) return;
    wellbeingSeedRef.current = true;
    try { if (localStorage.getItem('wellbeingSeeded')) return; localStorage.setItem('wellbeingSeeded', '1'); } catch { /* private mode */ }
    setSymptoms(prev => {
      const add = missingStarters(prev);
      return add.length ? [...prev, ...add] : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebase.authLoading, firebase.user, sync.isReady]);

  // Lost symptoms (entries kept, definition gone) come back hidden, once state has settled (same gate as the purge)
  const lostRestoreRef = useRef(false);
  useEffect(() => {
    if (lostRestoreRef.current || firebase.authLoading) return;
    if (firebase.user && !sync.isReady) return;
    lostRestoreRef.current = true;
    const add = lostSymptomsToRestore(symptoms, entries);
    if (!add.length) return;
    const next = [...symptoms, ...add];
    setSymptoms(next);
    syncNotifyRef.current?.('symptoms', next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebase.authLoading, firebase.user, sync.isReady]);

  // Long descriptions move into notes (full text from the linked plan item), a short subtext stays.
  // Re-checked whenever the lists change, so a cloud snapshot that lands at the same moment (and would
  // swallow the change notification) can't leave it undone; pushed explicitly for the same reason.
  useEffect(() => {
    if (firebase.authLoading) return;
    if (firebase.user && (!sync.isReady || !protocolPlan.items.length)) return;
    const planFor = (def) => protocolPlan.items.find((p) => (def.planItemId && p.itemId === def.planItemId) || p.linked?.id === def.id) || null;
    const nextStack = splitLongDescriptions(stackItems, planFor);
    const nextInputs = splitLongDescriptions(inputItems, planFor);
    const nextSymptoms = splitLongDescriptions(symptoms);
    if (nextStack !== stackItems) { setStackItems(nextStack); syncNotifyRef.current?.('stackItems', nextStack); }
    if (nextInputs !== inputItems) { setInputItems(nextInputs); syncNotifyRef.current?.('inputItems', nextInputs); }
    if (nextSymptoms !== symptoms) { setSymptoms(nextSymptoms); syncNotifyRef.current?.('symptoms', nextSymptoms); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebase.authLoading, firebase.user, sync.isReady, protocolPlan.items, stackItems, inputItems, symptoms]);

  // Protocol bulk actions: act immediately, undo restores the day exactly as it was
  const withProtocolUndo = (message, mutate) => {
    const dateKey = getDateKey(selectedDate);
    const stackSnapshot = clearDay(stackEntries, dateKey).removed;
    const inputSnapshot = clearDay(inputEntries, dateKey).removed;
    mutate(dateKey);
    setUndoToast({
      message,
      onUndo: () => {
        setStackEntries(prev => restoreDay(prev, dateKey, stackSnapshot));
        setInputEntries(prev => restoreDay(prev, dateKey, inputSnapshot));
      },
    });
  };

  const protocolCheckAll = () => withProtocolUndo('Checked all supplements due', (dateKey) => {
    const due = liveStackItems.filter(i => i.active && isScheduledForDate(i.schedule, selectedDate));
    setStackEntries(prev => {
      const next = { ...prev };
      due.forEach(item => {
        const key = `${dateKey}-${item.id}`;
        if (!next[key]) next[key] = { date: dateKey, itemId: item.id, dose: item.defaultDose, taken: true };
      });
      return next;
    });
    haptic('success');
  });

  const protocolClearDay = () => withProtocolUndo(`Cleared protocol for ${formatDate(selectedDate)}`, (dateKey) => {
    setStackEntries(prev => clearDay(prev, dateKey).next);
    setInputEntries(prev => clearDay(prev, dateKey).next);
    haptic('medium');
  });

  const protocolMatchYesterday = () => {
    const yesterday = new Date(selectedDate);
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = getDateKey(yesterday);
    const source = Object.values(clearDay(stackEntries, yesterdayKey).removed);
    if (source.length === 0) { setLastAction('No entries from yesterday'); return; }
    withProtocolUndo(`Matched ${formatDate(yesterday)}`, (dateKey) => {
      setStackEntries(prev => {
        const next = { ...prev };
        source.forEach(entry => {
          const item = liveStackItems.find(i => i.id === entry.itemId);
          if (item && item.active && isScheduledForDate(item.schedule, selectedDate)) {
            next[`${dateKey}-${item.id}`] = { date: dateKey, itemId: item.id, dose: carriedDose(item, entry.dose, yesterdayKey, dateKey), taken: true };
          }
        });
        return next;
      });
      haptic('success');
    });
  };

  // Desktop keyboard shortcuts
  useEffect(() => {
    if (!isDesktop) return;
    const handleKeyDown = (e) => {
      // Don't fire when typing in inputs/textareas
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
      // The symptom list owns 0-5 (rating) and, in AM/PM mode, the arrows (period).
      // Tabs stay reachable with Shift+1/2/3 and dates with [ and ] from anywhere.
      const listOwnsKeys = listKeyboardEnabled && appMode === 'symptoms' && !symptomEditMode;
      if (symptomEditMode || protocolEditMode) { if (e.key !== 'Escape') return; }
      if (listOwnsKeys && !e.shiftKey && /^[0-5]$/.test(e.key)) return;
      if (listOwnsKeys && trackingMode === 'ampm' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;

      const tabKey = e.shiftKey && /^Digit[1234]$/.test(e.code) ? e.code.slice(-1) : e.key;
      if (/^[123]$/.test(tabKey) || (tabKey === '4' && sleepAvailable)) { setShowSettings(false); setShowSleep(false); setShowPlan(false); }
      if (tabKey === '1') {
        setShowInsights(false);
        setAppMode('symptoms');
      } else if (tabKey === '2') {
        setShowInsights(false);
        setAppMode('stack');
      } else if (tabKey === '3' && sleepAvailable) {
        setShowInsights(false);
        setShowSleep(true);
      } else if (tabKey === '3' || (tabKey === '4' && sleepAvailable)) {
        setShowInsights(true); // Progress is always the last tab
      } else if (e.key === 'ArrowLeft' || e.key === '[') {
        e.preventDefault();
        changeDate(-1);
      } else if (e.key === 'ArrowRight' || e.key === ']') {
        e.preventDefault();
        changeDate(1); // same guard as the toolbar arrows: stops at today
      } else if (e.key === 't' || e.key === 'T') {
        setSelectedDate(new Date());
      } else if (e.key === 'Escape') {
        // Close modals in priority order
        if (showSymptomGraph) setShowSymptomGraph(null);
        else if (showSupplementGraph) setShowSupplementGraph(null);
        else if (showSettings) setShowSettings(false);
        else if (protocolSel) setProtocolSel(null);
        else if (showCalendar) setShowCalendar(false);
        else if (showExport) setShowExport(false);
        else if (showNoteModal) setShowNoteModal(false);
        else if (showSleep) setShowSleep(false);
        else if (showInsights) setShowInsights(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDesktop, listKeyboardEnabled, appMode, symptomEditMode, trackingMode, showSettings, showCalendar, showExport, showNoteModal, showSymptomGraph, showSupplementGraph, showInsights, showSleep, sleepAvailable, protocolSel]);

  // Handlers
  const changeDate = useCallback((days) => {
    setSelectedDate(prevDate => {
      const newDate = new Date(prevDate);
      newDate.setDate(newDate.getDate() + days);
      const today = new Date();
      today.setHours(23, 59, 59, 999);
      if (newDate > today) return prevDate;
      return newDate;
    });
    setLastAction('');
  }, []);

  const selectDate = useCallback((date) => {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    if (date > today) return;
    setSelectedDate(date);
    setShowCalendar(false);
    setLastAction('');
  }, []);

  // `note` undefined keeps whatever note the entry already has; a string replaces it ('' removes it)
  const quickLog = useCallback((symptomId, severity, timeOverride = null, note) => {
    const dateKey = getDateKey(selectedDate);
    const timeId = timeOverride || timePeriods[0].id;
    const key = `${dateKey}-${symptomId}-${timeId}`;

    justLoggedRef.current = true;

    setEntries(prev => {
      const text = (note === undefined ? prev[key]?.note : note)?.trim();
      return {
        ...prev,
        [key]: { time: timeId, severity, date: dateKey, symptomId, ...(text ? { note: text } : {}) }
      };
    });

    const symptom = symptoms.find(s => s.id === symptomId);
    const period = timePeriods.find(p => p.id === timeId);
    haptic('light');
    const severityLabel = severity === NA_SEVERITY ? 'N/A' : isWellbeing(symptom) ? `${severity} ${WELLBEING_LABELS[severity]}` : severity;
    setLastAction(`${symptom?.name}: ${severityLabel} (${period?.label || timeId})`);
  }, [selectedDate, timePeriods, symptoms]);

  // Talk mode: "make a note that I slept badly" goes on the end of the selected day's note
  const addDayNote = useCallback((text) => {
    const dateKey = getDateKey(selectedDate);
    setDailyNotes((prev) => {
      const existing = noteText(prev[dateKey]);
      return { ...prev, [dateKey]: { text: existing ? `${existing}\n${text}` : text } };
    });
  }, [selectedDate, setDailyNotes]);

  // A voice note always lands on today, keyed when it is saved (not when it was started)
  const saveVoiceNote = useCallback((text) => {
    const now = new Date();
    const dateKey = getDateKey(now);
    setDailyNotes((prev) => ({ ...prev, [dateKey]: { text: appendToNote(noteText(prev[dateKey]), text, now) } }));
    setShowVoiceNote(false);
    setCopyToastMessage("Saved to today's note");
    setTimeout(() => setCopyToastMessage(''), 2250);
  }, [setDailyNotes]);

  // Called from the launch tap itself: iOS only lets talk mode play audio if it starts inside a gesture
  const openTalkMode = useCallback(() => {
    // Only the engine in use: each one's priming touches the phone's audio session
    if (talkEngine === 'realtime') primeRemoteAudio();
    else primePlayback({ fresh: true });
    setTalkCost(null);
    // Deliberately does not touch appMode: every other caller is already on the Symptoms tab
    // (SymptomRows only renders there, and the overflow item only shows there), and forcing it
    // would throw a Home-screen user onto the dense list when the conversation ends.
    setShowInsights(false);
    setShowTalkMode(true);
  }, [talkEngine]);

  // One to three cuff readings arrive already averaged; the key is made here, outside the updater
  // (it carries a random suffix, and an updater must be pure). Undo is the only way back from a mistap: there is no edit.
  const saveBloodPressure = useCallback((record, at = new Date()) => {
    const key = mealKey(at);
    setBloodPressure((prev) => ({ ...prev, [key]: { time: at.toISOString(), ...record } }));
    haptic('light');
    setUndoToast({
      message: `Saved ${record.sys}/${record.dia}`,
      onUndo: () => setBloodPressure((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      }),
    });
  }, [setBloodPressure]);

  const deleteBloodPressure = useCallback((key) => {
    const removed = bloodPressure[key];
    if (!removed) return;
    setBloodPressure((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setUndoToast({
      message: `Deleted ${removed.sys}/${removed.dia}`,
      onUndo: () => setBloodPressure((prev) => ({ ...prev, [key]: removed })),
    });
  }, [bloodPressure, setBloodPressure]);

  const quickCopyData = useCallback(() => {
    const insights = getInsights(copyDays, entries, liveSymptoms);
    const data = generateAIDataExport(copyDays, entries, liveSymptoms, liveStackItems, stackEntries, dailyNotes, trackingMode, insights, liveInputItems, inputEntries, bloodPressure);
    navigator.clipboard.writeText(data);
    setCopyToastMessage(`Copied ${copyDays} day${copyDays > 1 ? 's' : ''} of tracking for AI chat`);
    haptic('light');
    setTimeout(() => setCopyToastMessage(''), 2250);
  }, [copyDays, entries, liveSymptoms, liveStackItems, stackEntries, dailyNotes, trackingMode, liveInputItems, inputEntries, bloodPressure]);

  const canGoForward = useMemo(() => {
    const tomorrow = new Date(selectedDate);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    return tomorrow <= today;
  }, [selectedDate]);

  // Tab badge data — uses deferred entries to avoid blocking during fast logging
  const tabBadges = useMemo(() => {
    const dateKey = getDateKey(selectedDate);
    const todaySymptomEntries = Object.values(deferredEntries).filter(e => e.date === dateKey);
    const todayStackEntries = Object.values(deferredStackEntries).filter(e => e.date === dateKey);
    const activeStackCount = liveStackItems.filter(i => i.active).length;
    const activeSymptomCount = liveSymptoms.filter(s => s.active).length;

    const symptomStatus = todaySymptomEntries.length === 0 ? 'none'
      : todaySymptomEntries.length >= activeSymptomCount ? 'all' : 'some';
    const stackStatus = todayStackEntries.length === 0 ? 'none'
      : todayStackEntries.length >= activeStackCount ? 'all' : 'some';

    return {
      symptoms: { count: todaySymptomEntries.length, total: activeSymptomCount, status: symptomStatus },
      stack: { taken: todayStackEntries.length, total: activeStackCount, status: stackStatus },
    };
  }, [deferredEntries, deferredStackEntries, liveStackItems, liveSymptoms, selectedDate]);

  // Mobile Protocol and Tracking: the day's two main actions and the list's +, in a bar above the
  // tabs. The + sits right above the ⋯ on both tabs, so adding is always in the same spot.
  const listBar = isDesktop || showInsights ? null
    : appMode === 'stack' && !protocolEditMode && protocolTab === 's' ? {
      buttons: [],
      onAdd: () => setAddFlow('supplement'),
      addLabel: 'Add supplement',
    }
    : appMode === 'stack' && !protocolEditMode && protocolTab === 'f' ? {
      buttons: [],
      onAdd: () => setAddFlow('factor'),
      addLabel: `Add ${FACTOR_LABEL.toLowerCase()}`,
    }
    : appMode === 'symptoms' && !symptomEditMode ? {
      buttons: [],
      onAdd: () => setAddFlow(symptomView === 'wellbeing' ? 'wellbeing' : 'symptom'),
      addLabel: symptomView === 'wellbeing' ? 'Add wellbeing' : 'Add symptom',
      segment: timePeriods.length > 1 ? { options: [{ id: 'all', label: 'All' }, ...timePeriods], value: symptomPeriod, onChange: setSymptomPeriod, label: 'Show all, AM or PM' } : null,
    }
    : null;

  // Get symptom entries for a given symptom
  // Main render
  return (
    <div
      style={{
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        background: '#08090A',
        minHeight: '100%',
        color: '#f8fafc',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'fixed',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
      }}
    >
    {/* Desktop is full-bleed so the nav rows run edge to edge; their contents and the page centre themselves */}
    <div
      style={{
        maxWidth: isDesktop ? 'none' : '500px',
        width: '100%',
        margin: '0 auto',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        background: isDesktop ? '#111827' : '#08090A',
        boxShadow: !isDesktop && window.innerWidth > 500 ? '0 0 40px rgba(0,0,0,0.5)' : 'none',
      }}
    >
      {/* Desktop Toolbar - replaces Header + BottomNav on desktop */}
      {isDesktop && (
        <DesktopToolbar
          selectedDate={selectedDate}
          changeDate={changeDate}
          canGoForward={canGoForward}
          setShowCalendar={setShowCalendar}
          setCalendarMonth={setCalendarMonth}
          appMode={appMode}
          setAppMode={setAppMode}
          listTab={appMode === 'symptoms' ? symptomView : protocolTab === 'f' ? 'habits' : 'stack'}
          onListTab={(tab) => {
            if (tab === 'symptoms' || tab === 'wellbeing') { setSymptomView(tab); setAppMode('symptoms'); }
            else { setProtocolTab(tab === 'habits' ? 'f' : 's'); setAppMode('stack'); }
          }}
          showInsights={showInsights}
          setShowInsights={setShowInsights}
          slotRef={setNavSlot}
          onCopyData={quickCopyData}
          copyDays={copyDays}
          onClearDay={appMode === 'symptoms' ? clearSymptomDay : protocolClearDay}
          onMatchYesterday={protocolMatchYesterday}
          onArrange={() => setSymptomEditMode(true)}
          settingsOpen={showSettings}
          onCloseSettings={() => setShowSettings(false)}
          onOpenSettings={() => setShowSettings((open) => !open)}
          garminSync={GARMIN_SYNC_ENABLED ? garminSync : null}
          garminSleepDays={garminSleepDays}
          showSleep={showSleep && sleepAvailable}
          showPlan={showPlan}
          setShowPlan={setShowPlan}
          editing={!showInsights && ((appMode === 'symptoms' && symptomEditMode) || (appMode === 'stack' && protocolEditMode))}
          setShowSleep={setShowSleep}
          sleepAvailable={sleepAvailable}
        />
      )}

      {/* Mobile Header - hidden on desktop, and on Home, which is always today */}
      {!isDesktop && !onHome && (
        <Header
          editTitle={showInsights ? null : appMode === 'stack' ? (protocolTab === 'f' ? 'Edit habits' : 'Edit supplements') : appMode === 'symptoms' ? (symptomView === 'wellbeing' ? 'Edit wellbeing' : 'Edit symptoms') : null}
          selectedDate={selectedDate}
          changeDate={changeDate}
          canGoForward={canGoForward}
          setShowCalendar={setShowCalendar}
          setCalendarMonth={setCalendarMonth}
          showInsights={showInsights}
          slotRef={setNavSlot}
          onMore={() => setShowQuickActions(!showQuickActions)}
          moreOn={showQuickActions}
          onBack={showInsights ? goHome : listBack.go}
          backLabel={showInsights ? 'Home' : listBack.label}
        />
      )}

      {/* Desktop Content Area */}
      {isDesktop ? (
        <div ref={scrollContainerRef} style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch',
        }}>
          <div style={{
            maxWidth: '1152px', // one width for every desktop view, matching the Garmin dashboard
            margin: '0 auto',
            padding: '16px',
            paddingBottom: '80px',
          }}>
            {showSleep && sleepAvailable ? (
              <SleepTab
                days={garminSleepDays}
                symptoms={liveSymptoms}
                entries={deferredEntries}
                stackItems={liveStackItems}
                stackEntries={deferredStackEntries}
                trackingMode={trackingMode}
              />
            ) : showInsights ? (
              <Insights
                user={firebase.user}
                entries={deferredEntries}
                symptoms={liveSymptoms}
                stackItems={liveStackItems}
                stackEntries={deferredStackEntries}
                inputItems={liveInputItems}
                inputEntries={inputEntries}
                dailyNotes={dailyNotes}
                insightsWindow={insightsWindow}
                setInsightsWindow={setInsightsWindow}
                onOpenGraph={setShowSymptomGraph}
                onOpenSupplementGraph={setShowSupplementGraph}
                isDesktop={true}
                barSlot={navSlot}
                trackingMode={trackingMode}
                setStackItems={setStackItems}
              />
            ) : appMode === 'stack' && showPlan ? (
              <ProtocolPlan
                plan={protocolPlan} items={planView} todayKey={planTodayKey} isDesktop
                selectedId={protocolTarget?.plan?.itemId || null}
                onSelect={setProtocolSel}
                panel={protocolPanel}
                onEditPlan={editPlanItem}
                onEndPlan={(item) => endProtocolItem(targetOfPlan(item))}
                onRemovePlan={(item) => removeProtocolItem(targetOfPlan(item))}
                onCreate={createPlanItem}
              />
            ) : appMode === 'stack' ? (
              <div className="pt-body">
              <ProtocolRows
                selection={protocolSel}
                onSelect={setProtocolSel}
                planTags={planTags}
                upcoming={planUpcoming}
                onAdd={setAddFlow}
                stackItems={liveStackItems}
                allStackItems={stackItems}
                allInputItems={inputItems}
                onRestoreDeleted={restoreDeletedItem}
                setStackItems={setStackItems}
                stackEntries={deferredStackEntries}
                setStackEntries={setStackEntries}
                inputItems={liveInputItems}
                setInputItems={setInputItems}
                inputEntries={inputEntries}
                setInputEntries={setInputEntries}
                selectedDate={selectedDate}
                setLastAction={setLastAction}
                search={protocolSearch}
                setSearch={setProtocolSearch}
                onOpenSupplementGraph={setShowSupplementGraph}
                onCheckAll={protocolCheckAll}
                onClearDay={protocolClearDay}
                onMatchYesterday={protocolMatchYesterday}
                onDeleteItem={(item, kind) => softDeleteItem(kind, item)}
                onEditItem={push((item, kind = 'supplement') => setItemPage({ kind, id: item.id }))}
                onHideItem={(item, kind) => removeItem(kind, item)}
                editing={protocolEditMode}
                setEditing={setProtocolEditMode}
                keyboardEnabled={listKeyboardEnabled}
                isDesktop={isDesktop}
                barSlot={navSlot}
                tab={protocolTab}
                onTab={setProtocolTab}
              />
              {protocolPanel && <aside className="pp-side">{protocolPanel}</aside>}
              </div>
            ) : (
              <SymptomRows
                symptoms={liveSymptoms}
                allSymptoms={symptoms}
                onRestoreDeleted={restoreDeletedItem}
                setSymptoms={setSymptoms}
                activeSymptoms={activeSymptoms}
                entries={deferredEntries}
                setEntries={setEntries}
                selectedDate={selectedDate}
                timePeriods={timePeriods}
                pinnedSymptoms={pinnedSymptoms}
                quickLog={quickLog}
                setLastAction={setLastAction}
                symptomSearch={symptomSearch}
                setSymptomSearch={setSymptomSearch}
                onOpenGraph={setShowSymptomGraph}
                onEditNote={() => setShowNoteModal(true)}
                onClearDay={clearSymptomDay}
                onDeleteSymptom={(symptom) => softDeleteItem('symptom', symptom)}
                onRemoveSymptom={(symptom) => removeItem('symptom', symptom)}
                onEditItem={push((symptom, order) => setItemPage({ kind: 'symptom', id: symptom.id, order }))}
                dayNote={noteText(dailyNotes[getDateKey(selectedDate)])}
                dailyNotes={dailyNotes}
                onFlareAnswer={addDayNote}
                view={symptomView}
                period={symptomPeriod}
                onView={setSymptomView}
                editing={symptomEditMode}
                setEditing={setSymptomEditMode}
                keyboardEnabled={listKeyboardEnabled}
                isDesktop={isDesktop}
                barSlot={navSlot}
              />
            )}
          </div>
        </div>
      ) : appMode === 'home' && !showInsights ? (
        <div style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
        }}>
          <Home
            ampm={trackingMode === 'ampm'}
            onSimpleChecklist={push(() => setShowSimpleProtocol(true))}
            onRapidEntry={push(() => setShowRapidEntry(true))}
            onTalkMode={() => openTalkMode()}
            onProgress={push(() => setShowInsights(true))}
            onFactors={push(() => { setProtocolTab('f'); openFromHome('stack'); })}
            onManage={push(() => setShowManage(true))}
            onNote={() => setShowNoteModal(true)}
            onBloodPressure={push(() => setShowBloodPressure('entry'))}
            stats={homeStats}
            flare={flare}
            flareModel={flareModel}
            onFlareSign={setFlareSign}
            showPattern={flarePattern}
            setShowPattern={setFlarePattern}
            onEndFlare={endFlare}
            onStartFlare={() => setFlareStart(true)}
            onSleep={push(() => setShowSleepNight(true))}
            onWellbeing={push(() => { setSymptomView('wellbeing'); openFromHome('symptoms'); })}
            onMore={() => setShowQuickActions(true)}
            onAdHoc={push(() => { setPillsAdding(true); setShowSimpleProtocol(true); })}
            onBpReadings={push(() => setShowBloodPressure('history'))}
            onCalendar={() => setShowCalendar(true)}
            onCopyData={quickCopyData}
            onSymptoms={push((p) => { periodOnOpen.current = trackingMode === 'ampm' ? p : null; setSymptomPeriod(periodOnOpen.current || 'all'); setSymptomView('symptoms'); openFromHome('symptoms'); })}
            onToast={setUndoToast}
            guide={homeGuide}
            progress={homeProgress}
          />
          {flareStart && (
            <FlareCheck
              manual
              isToday
              onPattern={() => { setFlareStart(false); setFlarePattern(true); }}
              onAnswer={({ causes }) => {
                addTodayLine(flareNoteLine({ flare: true, up: unusualToday(liveSymptoms, entries, new Date(), dailyNotes), causes }));
                setFlareStart(false);
              }}
              onDismiss={() => setFlareStart(false)}
            />
          )}
        </div>
      ) : (
        /* Mobile: tab-switching layout */
        <div ref={scrollContainerRef} className="mn-main" style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          paddingBottom: listBar ? '176px' : '110px',
          WebkitOverflowScrolling: 'touch',
        }}>
          <div style={{
            width: '100%',
          }}>
            {showInsights ? (
              <Insights
                user={firebase.user}
                entries={deferredEntries}
                symptoms={liveSymptoms}
                stackItems={liveStackItems}
                stackEntries={deferredStackEntries}
                inputItems={liveInputItems}
                inputEntries={inputEntries}
                dailyNotes={dailyNotes}
                insightsWindow={insightsWindow}
                setInsightsWindow={setInsightsWindow}
                onOpenGraph={setShowSymptomGraph}
                onOpenSupplementGraph={setShowSupplementGraph}
                barSlot={navSlot}
                trackingMode={trackingMode}
                setStackItems={setStackItems}
                focusSymptomId={insightsFocusSymptom}
              />
            ) : appMode === 'symptoms' ? (
              <SymptomRows
                symptoms={liveSymptoms}
                allSymptoms={symptoms}
                onRestoreDeleted={restoreDeletedItem}
                setSymptoms={setSymptoms}
                activeSymptoms={activeSymptoms}
                entries={deferredEntries}
                setEntries={setEntries}
                selectedDate={selectedDate}
                timePeriods={timePeriods}
                pinnedSymptoms={pinnedSymptoms}
                quickLog={quickLog}
                setLastAction={setLastAction}
                symptomSearch={symptomSearch}
                setSymptomSearch={setSymptomSearch}
                onOpenGraph={openSymptomInInsights}
                onEditNote={() => setShowNoteModal(true)}
                onClearDay={clearSymptomDay}
                onDeleteSymptom={(symptom) => softDeleteItem('symptom', symptom)}
                onRemoveSymptom={(symptom) => removeItem('symptom', symptom)}
                onEditItem={push((symptom, order) => setItemPage({ kind: 'symptom', id: symptom.id, order }))}
                dayNote={noteText(dailyNotes[getDateKey(selectedDate)])}
                dailyNotes={dailyNotes}
                onFlareAnswer={addDayNote}
                view={symptomView}
                period={symptomPeriod}
                onView={setSymptomView}
                editing={symptomEditMode}
                setEditing={setSymptomEditMode}
                keyboardEnabled={listKeyboardEnabled}
                isDesktop={isDesktop}
                barSlot={navSlot}
              />
            ) : (
              <ProtocolRows
                stackItems={liveStackItems}
                allStackItems={stackItems}
                allInputItems={inputItems}
                onRestoreDeleted={restoreDeletedItem}
                setStackItems={setStackItems}
                stackEntries={deferredStackEntries}
                setStackEntries={setStackEntries}
                inputItems={liveInputItems}
                setInputItems={setInputItems}
                inputEntries={inputEntries}
                setInputEntries={setInputEntries}
                selectedDate={selectedDate}
                setLastAction={setLastAction}
                search={protocolSearch}
                setSearch={setProtocolSearch}
                onOpenSupplementGraph={setShowSupplementGraph}
                onCheckAll={protocolCheckAll}
                onClearDay={protocolClearDay}
                onMatchYesterday={protocolMatchYesterday}
                onDeleteItem={(item, kind) => softDeleteItem(kind, item)}
                onEditItem={push((item, kind = 'supplement') => setItemPage({ kind, id: item.id }))}
                onHideItem={(item, kind) => removeItem(kind, item)}
                editing={protocolEditMode}
                setEditing={setProtocolEditMode}
                keyboardEnabled={listKeyboardEnabled}
                isDesktop={isDesktop}
                barSlot={navSlot}
                tab={protocolTab}
                onTab={setProtocolTab}
              />
            )}
          </div>
        </div>
      )}

      {/* Rapid Entry */}
      {showRapidEntry && (
        <RapidEntry
          symptoms={activeSymptoms}
          entries={entries}
          setEntries={setEntries}
          selectedDate={selectedDate}
          trackingMode={trackingMode}
          timePeriods={timePeriods}
          quickLog={quickLog}
          inputItems={liveInputItems}
          inputEntries={inputEntries}
          setInputEntries={setInputEntries}
          setCopyToastMessage={setCopyToastMessage}
          checkinBlocks={checkinBlocks}
          stackItems={liveStackItems}
          setStackItems={setStackItems}
          stackEntries={stackEntries}
          setStackEntries={setStackEntries}
          onSelectDate={selectDate}
          onAdvanced={push((list) => { if (list === 'habits') { setProtocolTab('f'); toList('stack'); } else { setSymptomView(list === 'wellbeing' ? 'wellbeing' : 'symptoms'); toList('symptoms'); } })}
          onHome={isDesktop ? undefined : goHome}
          instant={instantOpen}
          dailyNotes={dailyNotes}
          onFlareAnswer={addDayNote}
          onNote={isDesktop ? undefined : () => setShowNoteModal(true)}
          onClose={() => setShowRapidEntry(false)}
        />
      )}

      {!isDesktop && needsWelcome(guide) && (
        <Welcome
          trackingMode={trackingMode}
          // Shown again from Settings: start from what they track now, so Get started changes nothing unasked
          startPicks={guide.forced ? tracks : DEFAULT_PICKS}
          onDone={({ picks, mode }) => {
            const same = guide.forced && Object.keys(picks).every((k) => !!picks[k] === !!tracks[k]);
            if (!same) { setSavedTracks(picks); setCheckinBlocks(blocksForTracks(picks)); }
            if (mode !== trackingMode) setTrackingMode(mode);
            saveGuide({ ...guide, welcomed: true });
          }}
          onSignIn={push(() => { saveGuide({ ...guide, off: true }); setShowSettings(true); })}
        />
      )}

      {/* Simplified supplement checklist */}
      {addFlow && (
        <AddFlow
          kind={addFlow}
          onAdHoc={push(() => { setPillsAdding(true); setShowSimpleProtocol(true); })}
          stackItems={stackItems}
          setStackItems={setStackItems}
          symptoms={symptoms}
          setSymptoms={setSymptoms}
          inputItems={inputItems}
          setInputItems={setInputItems}
          entries={entries}
          stackEntries={stackEntries}
          inputEntries={inputEntries}
          setLastAction={setLastAction}
          onClose={() => setAddFlow(null)}
        />
      )}

      {showManage && (() => {
        const done = (fn) => () => { setShowManage(false); fn(); };
        const go = (fn) => push(done(fn));   // opens a page: slides in from the right
        // A list opened from here: its Done comes back to Manage
        const list = (fn) => go(() => { fn(); setListFrom('manage'); });
        const offList = usualDoses(liveStackItems, stackEntries);
        const plan = groupItems(protocolPlan.items, planTodayKey);
        const bp = bpTrend(bloodPressure);
        const bpCount = Object.values(bloodPressure || {}).filter((r) => Number.isFinite(r?.sys)).length;
        const noteKeys = Object.keys(dailyNotes).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k) && noteText(dailyNotes[k]).trim()).sort();
        // Today's progress on each list row: done out of all, counted like Home and the day dots
        const now = new Date();
        const live = liveSymptoms.filter((x) => x.active);
        const pills = supplementsTaken(liveStackItems, stackEntries, now);
        const habits = factorsLogged(liveInputItems, inputEntries, now);
        const today = {
          symptoms: trackingDayCount(live.filter((x) => !isWellbeing(x)), entries, timePeriods, now),
          wellbeing: trackingDayCount(live.filter(isWellbeing), entries, timePeriods, now),
          supplements: { n: pills.taken, all: pills.due },
          habits: { n: habits.logged, all: habits.total },
        };
        const hidden = [
          ...symptoms.map((item) => ({ kind: 'symptom', label: isWellbeing(item) ? 'wellbeing' : 'symptom', item })),
          ...stackItems.map((item) => ({ kind: 'supplement', label: 'supplement', item })),
          ...inputItems.map((item) => ({ kind: 'factor', label: 'factor', item })),
        ].filter((m) => isDeleted(m.item) || m.item.active === false)
          .map((m) => ({ ...m, deleted: isDeleted(m.item) }))
          .sort((a, b) => (a.deleted - b.deleted) || a.item.name.localeCompare(b.item.name));
        return (
          <Manage
            tracks={tracks}
            onTrack={startTracking}
            checkin={{ blocks: checkinBlocks, setBlocks: setCheckinBlocks, periods: timePeriods }}
            counts={{
              symptoms: liveSymptoms.filter((x) => x.active && !isWellbeing(x)).length,
              wellbeing: liveSymptoms.filter((x) => x.active && isWellbeing(x)).length,
              supplements: liveStackItems.filter((x) => x.active).length,
              adhoc: liveStackItems.filter((x) => !x.active && offList[x.id]).length,
              habits: liveInputItems.filter((x) => x.active !== false).length,
              plan: plan.upcoming.length + plan.active.length,
              planSub: plan.upcoming.length ? `${plan.upcoming.length} change${plan.upcoming.length === 1 ? '' : 's'} planned` : plan.active.length ? `${plan.active.length} running` : 'Nothing planned',
              bp: bpCount,
              bpSub: bp ? `Last ${bp.sys}/${bp.dia}` : 'No readings yet',
              notes: noteKeys.length,
              notesSub: noteKeys.length ? `Last: ${dayLabel(noteKeys[noteKeys.length - 1])}` : 'Any day',
            }}
            today={today}
            hidden={hidden}
            onRestore={(m) => bringBackItem(m.kind, m.item)}
            onDelete={(m) => softDeleteItem(m.kind, m.item)}
            on={{
              symptoms: list(() => { setSymptomView('symptoms'); openFromHome('symptoms'); }),
              wellbeing: list(() => { setSymptomView('wellbeing'); openFromHome('symptoms'); }),
              addSymptom: done(() => setAddFlow('symptom')),
              addWellbeing: done(() => setAddFlow('wellbeing')),
              supplements: list(() => { setProtocolTab('s'); openFromHome('stack'); }),
              addSupplement: done(() => setAddFlow('supplement')),
              adhoc: go(() => { setOverFromManage(true); setPillsAdding(true); setShowSimpleProtocol(true); }),
              habits: list(() => { setProtocolTab('f'); openFromHome('stack'); }),
              addHabit: done(() => setAddFlow('factor')),
              plan: go(() => { setPlanFromManage(true); setPlanNew(false); setShowPlan(true); }),
              addPlan: go(() => { setPlanFromManage(true); setPlanNew(true); setShowPlan(true); }),
              bp: go(() => { setOverFromManage(true); setShowBloodPressure('history'); }),
              addBp: go(() => { setOverFromManage(true); setShowBloodPressure('entry'); }),
              notes: push(() => setShowNotesList('Manage')),
              addNote: () => { setNoteAt(new Date()); setShowNoteModal(true); },
            }}
            onClose={() => setShowManage(false)}
          />
        );
      })()}

      {itemPage && !itemPage.fromPlan && renderItemPage()}

      {showSimpleProtocol && (
        <SimpleProtocol
          stackItems={liveStackItems}
          setStackItems={setStackItems}
          stackEntries={stackEntries}
          startAdding={pillsAdding}
          setStackEntries={setStackEntries}
          selectedDate={selectedDate}
          onSelectDate={selectDate}
          onFullDetail={push(() => toList('stack'))}
          onMatchYesterday={protocolMatchYesterday}
          onAdd={() => setAddFlow('supplement')}
          onHome={isDesktop ? undefined : overBack.go}
          backLabel={overBack.label}
          instant={instantOpen}
          onClose={() => { setShowSimpleProtocol(false); setPillsAdding(false); }}
        />
      )}

      {/* Talk mode */}
      {showTalkMode && (
        <TalkMode
          symptoms={activeSymptoms}
          entries={entries}
          selectedDate={selectedDate}
          trackingMode={trackingMode}
          timePeriods={timePeriods}
          quickLog={quickLog}
          addDayNote={addDayNote}
          engineKind={talkEngine}
          onCost={talkShowCost ? setTalkCost : undefined}
          setCopyToastMessage={setCopyToastMessage}
          onClose={() => setShowTalkMode(false)}
        />
      )}

      {showSleepNight && (
        <SleepNight
          days={garminSleepDays}
          user={GARMIN_SYNC_ENABLED ? firebase.user : null}
          onClose={() => setShowSleepNight(false)}
        />
      )}

      {showBloodPressure && (
        <BloodPressure
          records={bloodPressure}
          startOn={showBloodPressure}
          onSave={saveBloodPressure}
          onDelete={deleteBloodPressure}
          onHome={isDesktop ? undefined : overBack.go}
          backLabel={overBack.label}
          onClose={() => setShowBloodPressure(null)}
        />
      )}

      {/* Voice note (Home dock) */}
      {showVoiceNote && (
        <VoiceNote
          onSave={saveVoiceNote}
          onClose={() => setShowVoiceNote(false)}
          onTypeInstead={() => { setShowVoiceNote(false); setShowNoteModal(true); }}
        />
      )}

      {/* Note Modal */}
      {showNoteModal && (
        <NoteModal
          dailyNotes={dailyNotes}
          setDailyNotes={setDailyNotes}
          aiNotes={aiNotes}
          selectedDate={noteAt || selectedDate}
          onClose={() => { setShowNoteModal(false); setNoteAt(null); }}
          isDesktop={isDesktop}
          onVoice={isDesktop ? undefined : () => { setShowNoteModal(false); setNoteAt(null); setShowVoiceNote(true); }}
          // Phone, not over a check-in: the list of every note. Opened from that list, it just goes back to it.
          onList={isDesktop || showRapidEntry ? undefined : () => {
            setShowNoteModal(false); setNoteAt(null);
            if (!showNotesList) push(() => setShowNotesList(showManage ? 'Manage' : 'Home'))();
          }}
        />
      )}

      {showNotesList && !isDesktop && (
        <NotesList
          dailyNotes={dailyNotes}
          backLabel={showNotesList}
          onOpen={(date) => { setNoteAt(date); setShowNoteModal(true); }}
          onDelete={deleteDayNote}
          onClose={() => setShowNotesList(null)}
        />
      )}

      {/* Recovery modal — opened via ?action=load-backup URL. Big tappable
          button triggers the file picker via a direct user gesture (iOS Safari
          requires this for programmatic .click() on file inputs). */}
      {showRecoveryModal && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.85)',
          zIndex: 4000,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '20px',
        }}>
          <div style={{
            background: '#0f1115',
            border: '1px solid #334155',
            borderRadius: '14px',
            padding: '24px',
            maxWidth: '480px',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}>
            <div style={{ color: '#f8fafc', fontSize: '20px', fontWeight: '700' }}>
              Restore from backup
            </div>
            <div style={{ color: '#cbd5e1', fontSize: '14px', lineHeight: '1.5' }}>
              Tap the button below, then pick your backup JSON file from
              <b> Files → iCloud Drive → Downloads</b>. The merge is additive —
              your existing entries are kept, missing ones are restored.
            </div>
            <label
              htmlFor="recovery-file-input"
              style={{
                display: 'block',
                background: 'linear-gradient(135deg, #7c3aed, #6366f1)',
                border: 'none',
                borderRadius: '12px',
                padding: '18px 20px',
                color: '#fff',
                fontSize: '16px',
                fontWeight: '700',
                textAlign: 'center',
                cursor: 'pointer',
                userSelect: 'none',
              }}
            >
              Choose backup file
            </label>
            <input
              id="recovery-file-input"
              ref={recoveryFileInputRef}
              type="file"
              style={{ display: 'none' }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = (e) => {
                  try {
                    const backup = JSON.parse(e.target.result);
                    const counts = { added: 0, kept: 0 };
                    if (backup.symptoms) setSymptoms(prev => {
                      const map = new Map(prev.map(s => [s.id, s]));
                      backup.symptoms.forEach(s => { if (!map.has(s.id)) { map.set(s.id, s); counts.added++; } else counts.kept++; });
                      return Array.from(map.values());
                    });
                    if (backup.entries) setEntries(prev => {
                      const m = { ...prev };
                      Object.entries(backup.entries).forEach(([k, v]) => { if (!m[k]) { m[k] = v; counts.added++; } else counts.kept++; });
                      return m;
                    });
                    if (backup.dailyNotes) setDailyNotes(prev => {
                      const m = { ...prev };
                      Object.entries(backup.dailyNotes).forEach(([k, v]) => { if (!m[k]) { m[k] = typeof v === 'string' ? { text: v } : v; counts.added++; } else counts.kept++; });
                      return m;
                    });
                    if (backup.stackItems) setStackItems(prev => {
                      const map = new Map(prev.map(s => [s.id, s]));
                      backup.stackItems.forEach(s => { if (!map.has(s.id)) { map.set(s.id, s); counts.added++; } else counts.kept++; });
                      return Array.from(map.values());
                    });
                    if (backup.stackEntries) setStackEntries(prev => {
                      const m = { ...prev };
                      Object.entries(backup.stackEntries).forEach(([k, v]) => { if (!m[k]) { m[k] = v; counts.added++; } else counts.kept++; });
                      return m;
                    });
                    if (backup.inputItems) setInputItems(prev => {
                      const map = new Map(prev.map(s => [s.id, s]));
                      backup.inputItems.forEach(s => { if (!map.has(s.id)) { map.set(s.id, s); counts.added++; } else counts.kept++; });
                      return Array.from(map.values());
                    });
                    if (backup.inputEntries) setInputEntries(prev => {
                      const m = { ...prev };
                      Object.entries(backup.inputEntries).forEach(([k, v]) => { if (!m[k]) { m[k] = v; counts.added++; } else counts.kept++; });
                      return m;
                    });
                    if (backup.meals) setMeals(prev => {
                      const { merged, added } = mergeBackupMeals(prev, backup.meals);
                      const total = (backup.meals && typeof backup.meals === 'object' && !Array.isArray(backup.meals))
                        ? Object.keys(backup.meals).length : 0;
                      counts.added += added;
                      counts.kept += total - added;
                      return merged;
                    });
                    if (backup.bloodPressure) setBloodPressure(prev => {
                      const { merged, added } = mergeBackupMeals(prev, backup.bloodPressure);
                      const total = (backup.bloodPressure && typeof backup.bloodPressure === 'object' && !Array.isArray(backup.bloodPressure))
                        ? Object.keys(backup.bloodPressure).length : 0;
                      counts.added += added;
                      counts.kept += total - added;
                      return merged;
                    });
                    if (backup.trackingMode) setTrackingMode(backup.trackingMode);
                    if (backup.pinnedSymptoms) setPinnedSymptoms(new Set(backup.pinnedSymptoms));
                    alert(`Restore complete.\n\nAdded: ${counts.added}\nAlready present: ${counts.kept}\n\nBackup exported: ${backup.exportedAt || '(unknown)'}\nApp version: ${backup.version || '(unknown)'}`);
                    setShowRecoveryModal(false);
                  } catch (err) {
                    alert(`Error: ${err.message}\n\nMake sure you selected a valid JSON backup file.`);
                  }
                };
                reader.onerror = () => alert('FileReader error: could not read the file.');
                reader.readAsText(file);
                event.target.value = '';
              }}
            />
            <button
              onClick={() => setShowRecoveryModal(false)}
              style={{
                background: 'transparent',
                border: '1px solid #334155',
                borderRadius: '8px',
                padding: '10px',
                color: '#cbd5e1',
                fontSize: '14px',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <div style={{ color: '#64748b', fontSize: '12px', lineHeight: '1.4' }}>
              Doesn't show your .json file? Tap "Browse" in the file picker and
              navigate manually. If the file is grayed out, your iCloud is
              still downloading it — wait a few seconds and try again.
            </div>
          </div>
        </div>
      )}

      {/* Data-loss banner: detected current localStorage has shrunk vs newest snapshot */}
      {dataLossSnapshot && (
        <div style={{
          position: 'fixed',
          top: 'calc(20px + env(safe-area-inset-top))',
          left: '50%',
          transform: 'translateX(-50%)',
          maxWidth: 'calc(100vw - 40px)',
          background: '#7f1d1d',
          color: '#fff',
          padding: '14px 18px',
          borderRadius: '10px',
          fontSize: '13px',
          zIndex: 3000,
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.4)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        }}>
          <div style={{ fontWeight: '600', fontSize: '14px' }}>
            Possible data loss detected
          </div>
          <div style={{ fontSize: '13px', lineHeight: '1.4' }}>
            You currently have <b>{dataLossSnapshot.currentCount}</b> items, but a snapshot from{' '}
            {new Date(dataLossSnapshot.ts).toLocaleString()} ({dataLossSnapshot.label}) has{' '}
            <b>{dataLossSnapshot.itemCount}</b>. Restore it?
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={() => {
                const ok = restoreSnapshot(dataLossSnapshot.id);
                if (ok) {
                  alert('Restored. Reloading.');
                  window.location.reload();
                } else {
                  alert('Restore failed.');
                }
              }}
              style={{
                background: '#fff',
                color: '#7f1d1d',
                border: 'none',
                borderRadius: '6px',
                padding: '8px 14px',
                fontSize: '13px',
                fontWeight: '600',
                cursor: 'pointer',
              }}
            >
              Restore snapshot
            </button>
            <button
              onClick={() => setDataLossSnapshot(null)}
              style={{
                background: 'transparent',
                color: '#fecaca',
                border: '1px solid #fecaca',
                borderRadius: '6px',
                padding: '8px 14px',
                fontSize: '13px',
                cursor: 'pointer',
              }}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {planHideSheet}
      <UndoToast toast={undoToast} onDismiss={dismissUndoToast} isDesktop={isDesktop} />

      {talkCost && !showTalkMode && <TalkCostCard stats={talkCost} onDismiss={() => setTalkCost(null)} />}

      {/* Toast Notification */}
      {copyToastMessage && (
        <div style={{
          position: 'fixed',
          top: 'calc(20px + env(safe-area-inset-top))',
          left: '50%',
          transform: 'translateX(-50%)',
          background: 'rgba(99, 102, 241, 0.95)',
          color: '#fff',
          padding: '12px 20px',
          borderRadius: '8px',
          fontSize: '14px',
          fontWeight: '500',
          zIndex: 2000,
          boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)',
          textAlign: 'center',
        }}>
          {copyToastMessage}
        </div>
      )}

      {/* Calendar Modal */}
      {showCalendar && (
        <Calendar
          selectedDate={selectedDate}
          selectDate={selectDate}
          calendarMonth={calendarMonth}
          setCalendarMonth={setCalendarMonth}
          entries={deferredEntries}
          onClose={() => setShowCalendar(false)}
          isDesktop={isDesktop}
        />
      )}

      {/* Insights - mobile only as overlay (desktop renders inline) */}

      {/* Symptom Graph */}
      {showSymptomGraph && (
        <SymptomGraph
          primarySymptomId={showSymptomGraph}
          symptoms={liveSymptoms}
          activeSymptoms={activeSymptoms}
          entries={deferredEntries}
          trackingMode={trackingMode}
          onClose={() => setShowSymptomGraph(null)}
          onChangeSymptom={setShowSymptomGraph}
          isDesktop={isDesktop}
        />
      )}

      {/* Supplement Graph */}
      {showSupplementGraph && (
        <SupplementGraph
          primaryItemId={showSupplementGraph}
          stackItems={liveStackItems}
          stackEntries={deferredStackEntries}
          symptoms={liveSymptoms}
          entries={deferredEntries}
          trackingMode={trackingMode}
          onClose={() => setShowSupplementGraph(null)}
          onChangeItem={setShowSupplementGraph}
          isDesktop={isDesktop}
        />
      )}

      {/* Settings */}
      {showSettings && (
        <Settings
          onShowGuide={isDesktop ? undefined : () => { startGuide(new Date(), true); setShowSettings(false); goHome(); }}
          backLabel={underLabel}
          user={firebase.user}
          onRestoreDeleted={restoreDeletedItem}
          onDeleteNow={purgeItemNow}
          syncing={sync.syncing}
          lastSynced={sync.lastSynced}
          syncError={sync.syncError}
          setSyncError={sync.setSyncError}
          firebaseError={firebase.firebaseError}
          authError={firebase.authError}
          setAuthError={firebase.setAuthError}
          signInWithGoogle={firebase.signInWithGoogle}
          signInWithEmail={firebase.signInWithEmail}
          forgotPassword={firebase.forgotPassword}
          signOut={firebase.signOut}
          trackingMode={trackingMode}
          setTrackingMode={setTrackingMode}
          symptoms={symptoms}
          setSymptoms={setSymptoms}
          entries={deferredEntries}
          setEntries={setEntries}
          dailyNotes={dailyNotes}
          setDailyNotes={setDailyNotes}
          stackItems={stackItems}
          setStackItems={setStackItems}
          stackEntries={deferredStackEntries}
          setStackEntries={setStackEntries}
          pinnedSymptoms={pinnedSymptoms}
          setPinnedSymptoms={setPinnedSymptoms}
          inputItems={inputItems}
          setInputItems={setInputItems}
          inputEntries={inputEntries}
          setInputEntries={setInputEntries}
          meals={meals}
          setMeals={setMeals}
          bloodPressure={bloodPressure}
          setBloodPressure={setBloodPressure}
          copyDays={copyDays}
          setCopyDays={setCopyDays}
          talkEngine={talkEngine}
          setTalkEngine={setTalkEngine}
          talkShowCost={talkShowCost}
          setTalkShowCost={setTalkShowCost}
          setLastAction={setLastAction}
          setCopyToastMessage={setCopyToastMessage}
          setShowExport={setShowExport}
          setShowSettings={setShowSettings}
          isDesktop={isDesktop}
          garminSync={garminSync}
          garminSleepDays={garminSleepDays}
          onForcePush={() => sync.forcePush({
            symptoms,
            entries,
            dailyNotes,
            stackItems,
            stackEntries,
            pinnedSymptoms: [...pinnedSymptoms],
            trackingMode,
            inputItems,
            inputEntries,
            meals,
            bloodPressure,
          })}
          onForcePull={sync.forcePull}
        />
      )}

      {/* Export */}
      {showExport && (
        <Export
          entries={deferredEntries}
          symptoms={liveSymptoms}
          dailyNotes={dailyNotes}
          stackItems={liveStackItems}
          stackEntries={deferredStackEntries}
          trackingMode={trackingMode}
          inputItems={liveInputItems}
          inputEntries={inputEntries}
          bloodPressure={bloodPressure}
          setCopyToastMessage={setCopyToastMessage}
          onClose={() => setShowExport(false)}
          isDesktop={isDesktop}
        />
      )}

      {!isDesktop && showPlan && (
        <ProtocolPlan plan={protocolPlan} items={planView} todayKey={planTodayKey} isDesktop={false} startNew={planNew} onAddToList={addPlanToList} onEditPlan={editPlanItem} onEndPlan={(item, data) => endProtocolItem(targetOfPlan(item), data)} onRemovePlan={(item) => removeProtocolItem(targetOfPlan(item))} onCreate={createPlanItem} onEditLinked={(item) => { const k = item.linked?.kind; const list = k === 'supplement' ? stackItems : k === 'factor' ? inputItems : null; if (!list?.some((d) => d.id === item.linked.id && !d.deletedAt)) return false; setItemPage({ kind: k, id: item.linked.id, fromPlan: true }); return true; }} backLabel={planFromManage ? 'Manage' : underLabel} onClose={() => { setShowPlan(false); setPlanNew(false); if (planFromManage) { setPlanFromManage(false); backToManage(); } }} />
      )}
      {!isDesktop && showPlan && itemPage?.fromPlan && renderItemPage()}
      <PlanAlerts
        plan={protocolPlan}
        todayKey={planTodayKey}
        stackItems={stackItems}
        inputItems={inputItems}
        onAddToList={addPlanToList}
        onHideLinked={hidePlanLinked}
        ready={!firebase.authLoading && (!firebase.user || (sync.isReady && protocolPlan.loaded))}
        onOpenPlan={push(() => { setShowPlan(true); setShowInsights(false); if (isDesktop) { setAppMode('stack'); setShowSleep(false); setShowSettings(false); } })}
      />

      {/* Bottom Navigation - mobile only, hide when in edit modes */}
      {!isDesktop && (
        <BottomNav
          appMode={appMode}
          setAppMode={setAppMode}
          showInsights={showInsights}
          setShowInsights={setShowInsights}
          insightsSubtab={insightsSubtab}
          setInsightsSubtab={setInsightsSubtab}
          showSettings={showSettings}
          setShowSettings={setShowSettings}
          showExport={showExport}
          setShowExport={setShowExport}
          showQuickActions={showQuickActions}
          setShowQuickActions={setShowQuickActions}
          // Symptoms page actions
          onCopyData={quickCopyData}
          copyDays={copyDays}
          onEditNote={() => setShowNoteModal(true)}
          onEditSymptoms={push(() => { setAppMode('symptoms'); setShowInsights(false); setSymptomEditMode(true); })}
          onClearSymptoms={clearSymptomDay}
          onRapidEntry={push(() => { setAppMode('symptoms'); setShowInsights(false); setShowRapidEntry(true); })}
          onSelectDate={selectDate}
          dayStatus={appMode === 'symptoms'
            ? (d) => trackingDayStatus(activeSymptoms, entries, timePeriods, d)
            : (d) => protocolDayStatus(liveStackItems, stackEntries, d)}
          // Stack page actions
          onCheckAll={protocolCheckAll}
          onClear={protocolClearDay}
          onEditProtocol={push(() => { setAppMode('stack'); setShowInsights(false); setProtocolEditMode(true); })}
          onOpenPlan={push(() => setShowPlan(true))}
          planHint={planHint}
          onBloodPressure={push(() => setShowBloodPressure('history'))}
          bloodPressureHint={bpLastValue(bloodPressure)}
          actions={listBar}
          symptoms={liveSymptoms}
          entries={deferredEntries}
          trackingMode={trackingMode}
          selectedDate={selectedDate}
        />
      )}
    </div>
    </div>
  );
}

export default App;
