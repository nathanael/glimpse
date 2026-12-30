import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import './desktopNav.css';
import './settings.css';
import { CloseButton, useRiseIn } from './overlay';
import NavBar from './NavBar';
import { isDeleted, liveItems, countEntriesFor, daysUntilPurge, RETENTION_DAYS } from '../utils/softDelete';
import { trackingModes, GARMIN_SYNC_ENABLED } from '../utils/constants';
import { isStandalone, getDateKey, haptic, generateAIDataExport, updateApp } from '../utils/helpers';
import { mergeSupplements, previewMerge } from '../utils/supplementTools';
import { listSnapshots, restoreSnapshot, saveSnapshot } from '../utils/snapshots';
import { APP_VERSION } from '../version';
import { mergeBackupMeals } from '../food/mealBackup';
import { fetchGarminSteps } from '../utils/garminSteps';

const chevron = <svg viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6" /></svg>;

// One row pattern: label + description left, control right
function Row({ title, desc, children, stack, danger }) {
  return (
    <div className={`st-row ${stack ? 'stack' : ''} ${danger ? 'danger' : ''}`}>
      <div className="st-txt"><b>{title}</b>{desc && <small>{desc}</small>}</div>
      {children && <div className="st-ctl">{children}</div>}
    </div>
  );
}

function Seg({ options, value, onChange, desktop }) {
  return (
    <div className={desktop ? 'dn-seg sm' : 'u-seg'}>
      {options.map(([key, label]) => (
        <button key={key} className={key === value ? 'on' : ''} onClick={() => onChange(key)}>{label}</button>
      ))}
    </div>
  );
}

export default function Settings({
  onShowGuide,   // phone: start the first-week guide again (welcome, then Getting started on Home)
  user,
  syncing,
  lastSynced,
  syncError,
  setSyncError,
  firebaseError,
  authError,
  setAuthError,
  signInWithGoogle,
  signInWithEmail,
  forgotPassword,
  signOut,
  trackingMode,
  setTrackingMode,
  symptoms,
  setSymptoms,
  entries,
  setEntries,
  dailyNotes,
  setDailyNotes,
  stackItems,
  setStackItems,
  stackEntries,
  setStackEntries,
  pinnedSymptoms,
  setPinnedSymptoms,
  inputItems,
  setInputItems,
  inputEntries,
  setInputEntries,
  meals,
  setMeals,
  bloodPressure,
  setBloodPressure,
  copyDays,
  setCopyDays,
  talkEngine,
  setTalkEngine,
  talkShowCost,
  setTalkShowCost,
  setLastAction,
  setCopyToastMessage,
  setShowExport,
  setShowSettings,
  backLabel = 'Back',   // phone: the page under Settings, for the ‹ back link
  isDesktop,
  garminSync,
  garminSleepDays = [],
  onForcePush,
  onRestoreDeleted,
  onDeleteNow,
  onForcePull,
}) {
  // Buttons: desktop keeps the nav's flat dn-btn; the phone uses the shared u-btn (ui.css)
  const PHONE_BTN = { '': '', primary: 'primary', ghost: 'quiet', danger: 'danger', 'danger solid': 'danger solid', 'ghost danger': 'danger ghost' };
  const btn = (v = '') => (isDesktop ? `dn-btn ${v}`.trim() : `u-btn sm ${PHONE_BTN[v] ?? ''}`.trim());
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [confirmFullReset, setConfirmFullReset] = useState(false);
  const [garminEmail, setGarminEmail] = useState('');
  const [garminPassword, setGarminPassword] = useState('');
  const [garminMfaCode, setGarminMfaCode] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [isSignUp, setIsSignUp] = useState(false);
  const [checkingForUpdates, setCheckingForUpdates] = useState(false);
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergeTarget, setMergeTarget] = useState('');
  const [mergeSource, setMergeSource] = useState('');
  const [mergeStrategy, setMergeStrategy] = useState('sum');
  const [confirmMerge, setConfirmMerge] = useState(false);


  const [showRestore, setShowRestore] = useState(false);
  const [snapshots, setSnapshots] = useState([]);
  const [confirmRestoreId, setConfirmRestoreId] = useState(null);
  const [pullPreview, setPullPreview] = useState(null);
  const [pullBusy, setPullBusy] = useState(false);
  const [page, setPage] = useState('main'); // mobile drill-in: main | data | recovery
  const [activeSection, setActiveSection] = useState('st-general');
  const bodyRef = useRef(null);
  const rootRef = useRef(null);
  useRiseIn(rootRef);
  const railLock = useRef(null);

  const refreshSnapshots = () => setSnapshots(listSnapshots());

  const handlePullMerge = async () => {
    if (!onForcePull || pullBusy) return;
    setPullBusy(true);
    try {
      const result = await onForcePull({ destructive: false });
      if (!result) {
        alert('Pull failed — cloud fetch returned nothing.');
        return;
      }
      const total = Object.values(result.summary).reduce((a, b) => a + b, 0);
      const detail = Object.entries(result.summary).map(([d, n]) => `${d}=${n}`).join(' ');
      setCopyToastMessage?.(`Pulled (merge) ${total}: ${detail}`);
      setTimeout(() => setCopyToastMessage?.(''), 5000);
    } finally {
      setPullBusy(false);
    }
  };

  const handlePullReplacePreview = async () => {
    if (pullBusy) return;
    setPullBusy(true);
    try {
      // Fetch cloud, show what would change, do NOT apply yet
      const user = window.firebase?.auth().currentUser;
      if (!user) { alert('Not signed in'); return; }
      const doc = await window.firebase.firestore().collection('users').doc(user.uid).get({ source: 'server' });
      const c = doc.data();
      if (!c) { alert('Cloud doc not found'); return; }
      const pre = {};
      for (const [name, k] of Object.entries({
        symptoms: 'symptomTracker_symptoms', entries: 'symptomTracker_entries',
        dailyNotes: 'symptomTracker_notes', stackItems: 'symptomTracker_stackItems',
        stackEntries: 'symptomTracker_stackEntries', pinnedSymptoms: 'symptomTracker_pinned',
        trackingMode: 'symptomTracker_mode', inputItems: 'symptomTracker_inputItems',
        inputEntries: 'symptomTracker_inputEntries', meals: 'symptomTracker_meals',
        bloodPressure: 'symptomTracker_bloodPressure',
      })) {
        let cv = c[name]; try { if (typeof cv === 'string') cv = JSON.parse(cv); } catch {}
        let lv = null; try { lv = JSON.parse(localStorage.getItem(k) || 'null'); } catch {}
        const sz = v => Array.isArray(v) ? v.length : (v && typeof v === 'object') ? Object.keys(v).length : (v != null ? 1 : 0);
        pre[name] = { cloud: sz(cv), local: sz(lv) };
      }
      setPullPreview(pre);
    } finally {
      setPullBusy(false);
    }
  };

  const handlePullReplaceConfirm = async () => {
    if (!onForcePull) return;
    setPullBusy(true);
    try {
      const result = await onForcePull({ destructive: true });
      if (!result) {
        alert('Pull failed');
        return;
      }
      const total = Object.values(result.summary).reduce((a, b) => a + b, 0);
      setCopyToastMessage?.(`REPLACED with cloud (${total} items). Snapshot saved as ${result.snapshotId}.`);
      setTimeout(() => setCopyToastMessage?.(''), 8000);
      setPullPreview(null);
    } finally {
      setPullBusy(false);
    }
  };

  const handleRestore = (id) => {
    if (confirmRestoreId !== id) {
      setConfirmRestoreId(id);
      return;
    }
    // Save a snapshot of the CURRENT state before restoring, in case the
    // restore turns out to be wrong too.
    saveSnapshot('preRestore');
    const ok = restoreSnapshot(id);
    if (!ok) {
      alert('Restore failed');
      return;
    }
    alert('Restored. Reloading…');
    window.location.reload();
  };

  const mergePreview = (mergeTarget && mergeSource && mergeTarget !== mergeSource)
    ? previewMerge(stackEntries, mergeTarget, mergeSource)
    : null;

  const fileInputRef = useRef(null);

  const clearAllData = () => {
    if (!confirmClearData) {
      setConfirmClearData(true);
      return;
    }
    setEntries(() => ({}));
    setStackEntries(() => ({}));
    setInputEntries(() => ({}));
    setDailyNotes(() => ({}));
    setConfirmClearData(false);
    setLastAction('All data cleared');
  };

  const fullReset = () => {
    if (!confirmFullReset) {
      setConfirmFullReset(true);
      return;
    }
    localStorage.clear();
    window.location.reload();
  };

  const backupToFile = async () => {
    // Steps live only in the cloud (the Mac pushes them), so read them now; a failure
    // (offline, signed out) still saves everything else
    const garminSteps = await fetchGarminSteps().catch((e) => {
      console.warn('[backup] could not read Garmin steps:', e);
      return [];
    });
    const backup = {
      version: APP_VERSION,
      exportedAt: new Date().toISOString(),
      symptoms,
      entries,
      dailyNotes,
      stackItems,
      stackEntries,
      trackingMode,
      pinnedSymptoms: [...pinnedSymptoms],
      inputItems,
      inputEntries,
      meals,
      bloodPressure,
      garminSleep: garminSleepDays,
      garminSteps,
    };

    const json = JSON.stringify(backup, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `glimpse-backup-${getDateKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setLastAction('Backup downloaded - save to iCloud Drive');
  };

  const restoreFromFile = (event) => {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const backup = JSON.parse(e.target.result);

        // Merge restore: backup fills in missing data without overwriting existing
        // Count additions outside setState closures to avoid batching issues
        const addedRef = { count: 0 };
        if (backup.symptoms) setSymptoms(prev => {
          const map = new Map(prev.map(s => [s.id, s]));
          backup.symptoms.forEach(s => { if (!map.has(s.id)) { map.set(s.id, s); addedRef.count++; } });
          return Array.from(map.values());
        });
        if (backup.entries) setEntries(prev => {
          const merged = { ...prev };
          Object.entries(backup.entries).forEach(([k, v]) => { if (!merged[k]) { merged[k] = v; addedRef.count++; } });
          return merged;
        });
        if (backup.dailyNotes) setDailyNotes(prev => {
          const merged = { ...prev };
          Object.entries(backup.dailyNotes).forEach(([k, v]) => { if (!merged[k]) { merged[k] = typeof v === 'string' ? { text: v } : v; addedRef.count++; } });
          return merged;
        });
        if (backup.stackItems) setStackItems(prev => {
          const map = new Map(prev.map(s => [s.id, s]));
          backup.stackItems.forEach(s => { if (!map.has(s.id)) { map.set(s.id, s); addedRef.count++; } });
          return Array.from(map.values());
        });
        if (backup.stackEntries) setStackEntries(prev => {
          const merged = { ...prev };
          Object.entries(backup.stackEntries).forEach(([k, v]) => { if (!merged[k]) { merged[k] = v; addedRef.count++; } });
          return merged;
        });
        if (backup.inputItems) setInputItems(prev => {
          const map = new Map(prev.map(s => [s.id, s]));
          backup.inputItems.forEach(s => { if (!map.has(s.id)) { map.set(s.id, s); addedRef.count++; } });
          return Array.from(map.values());
        });
        if (backup.inputEntries) setInputEntries(prev => {
          const merged = { ...prev };
          Object.entries(backup.inputEntries).forEach(([k, v]) => { if (!merged[k]) { merged[k] = v; addedRef.count++; } });
          return merged;
        });
        if (backup.meals) setMeals(prev => {
          const { merged, added } = mergeBackupMeals(prev, backup.meals);
          addedRef.count += added;
          return merged;
        });
        if (backup.bloodPressure) setBloodPressure(prev => {
          const { merged, added } = mergeBackupMeals(prev, backup.bloodPressure);
          addedRef.count += added;
          return merged;
        });
        if (backup.trackingMode) setTrackingMode(backup.trackingMode);
        if (backup.pinnedSymptoms) setPinnedSymptoms(new Set(backup.pinnedSymptoms));

        const msg = addedRef.count > 0
          ? `Merged ${addedRef.count} missing entries from backup`
          : 'Backup loaded but no missing entries — all data already present';
        if (setCopyToastMessage) {
          setCopyToastMessage(msg);
          setTimeout(() => setCopyToastMessage(''), 6000);
        } else {
          alert(msg);
        }
        setLastAction(msg);
      } catch (err) {
        const msg = `Error loading backup: ${err.message}`;
        if (setCopyToastMessage) {
          setCopyToastMessage(msg);
          setTimeout(() => setCopyToastMessage(''), 6000);
        } else {
          alert(msg);
        }
        setLastAction(msg);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleEmailSignIn = async (e) => {
    e.preventDefault();
    const success = await signInWithEmail(authEmail, authPassword, isSignUp);
    if (success) {
      setAuthEmail('');
      setAuthPassword('');
    }
  };

  const handleForgotPassword = async () => {
    const success = await forgotPassword(authEmail);
    if (success) {
      alert('Password reset email sent to ' + authEmail + '\n\nCheck your inbox (and spam folder).');
    }
  };

  const recentlyDeleted = [
    ...(symptoms || []).filter(isDeleted).map(item => ({ kind: 'symptom', label: 'Symptom', item, entryCount: countEntriesFor(entries, item.id, 'symptomId') })),
    ...(stackItems || []).filter(isDeleted).map(item => ({ kind: 'supplement', label: 'Supplement', item, entryCount: countEntriesFor(stackEntries, item.id, 'itemId') })),
    ...(inputItems || []).filter(isDeleted).map(item => ({ kind: 'factor', label: 'Habit', item, entryCount: countEntriesFor(inputEntries, item.id, 'inputId') })),
  ].map(row => ({ ...row, daysLeft: daysUntilPurge(row.item) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  // Desktop: the rail highlights the last section whose top has passed a line near the top of the
  // scroll area. A rail click sets the highlight directly and holds it until the smooth scroll settles.
  useEffect(() => {
    const body = bodyRef.current;
    if (!isDesktop || !body) return;
    const onScroll = () => {
      if (railLock.current) {
        clearTimeout(railLock.current);
        railLock.current = setTimeout(() => { railLock.current = null; }, 150);
        return;
      }
      const line = body.getBoundingClientRect().top + 100;
      let current = null;
      body.querySelectorAll('.st-section[id]').forEach((sec) => {
        if (!current || sec.getBoundingClientRect().top <= line) current = sec.id;
      });
      if (current) setActiveSection(current);
    };
    body.addEventListener('scroll', onScroll, { passive: true });
    return () => body.removeEventListener('scroll', onScroll);
  }, [isDesktop]);

  const goToSection = (id) => {
    setActiveSection(id);
    clearTimeout(railLock.current);
    railLock.current = setTimeout(() => { railLock.current = null; }, 150);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const checkForUpdates = async () => {
    if (checkingForUpdates) return;
    setCheckingForUpdates(true);
    haptic('light');
    await updateApp();
  };

  const copyForAI = (days) => {
    const data = generateAIDataExport(days, entries, liveItems(symptoms), liveItems(stackItems), stackEntries, dailyNotes, trackingMode, null, liveItems(inputItems), inputEntries, bloodPressure);
    navigator.clipboard.writeText(data);
    setCopyToastMessage(`Copied ${days} days of tracking for AI chat`);
    haptic('light');
    setTimeout(() => setCopyToastMessage(''), 2250);
  };

  const garminAgo = () => {
    const diff = Math.round((Date.now() - new Date(garminSync.lastSync).getTime()) / 60000);
    if (diff < 1) return 'just now';
    if (diff < 60) return `${diff} min ago`;
    return `${Math.round(diff / 60)}h ago`;
  };

  const syncLabel = syncing ? 'Syncing…'
    : syncError ? 'Sync error'
    : lastSynced ? `Synced ${lastSynced.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
    : 'Auto-sync on';

  // ---- Sections ----
  const general = (
    <section className="st-section" id="st-general">
      <h3>General</h3><p>How tracking and copying behave.</p>
      <div className="st-group">
        <Row stack title="Tracking mode" desc="Log each symptom once a day, or separately for AM and PM.">
          <Seg desktop={isDesktop} options={Object.entries(trackingModes).map(([key, mode]) => [key, mode.label])} value={trackingMode} onChange={setTrackingMode} />
        </Row>
        <Row stack title="Days of data to copy" desc={isDesktop ? 'How many days of data the Copy button in the top bar puts on your clipboard.' : 'How many days of data “Copy for AI” in the ⋯ menu puts on your clipboard.'}>
          <Seg desktop={isDesktop} options={[1, 7, 14, 30, 60].map((d) => [d, String(d)])} value={copyDays} onChange={setCopyDays} />
        </Row>
        <Row stack title="Talk mode voice" desc="Which live voice runs the conversation in talk mode.">
          <Seg desktop={isDesktop} options={[['gemini', 'Gemini'], ['realtime', 'OpenAI']]} value={talkEngine} onChange={setTalkEngine} />
        </Row>
        <Row stack title="Show talk mode cost" desc="After each conversation, show what it cost on the model in use, and what that adds up to per month.">
          <Seg desktop={isDesktop} options={[[true, 'On'], [false, 'Off']]} value={talkShowCost} onChange={setTalkShowCost} />
        </Row>
      </div>
    </section>
  );

  const recoveryRows = (
    <>
      <Row stack title="Pull & merge from cloud" desc="Keeps both sides; newer entry wins. A snapshot is saved first.">
        <button className={btn('')} onClick={handlePullMerge} disabled={pullBusy}>{pullBusy ? 'Pulling…' : 'Pull & merge'}</button>
      </Row>
      <Row stack title="Local snapshots" desc="Saved automatically before every pull or push and at app start. Restoring overwrites local data, then reloads.">
        <button className={btn('ghost')} onClick={() => { saveSnapshot('manual'); refreshSnapshots(); setShowRestore(true); }}>Save one now</button>
        <button className={btn('')} onClick={() => { refreshSnapshots(); setShowRestore(s => !s); }}>{showRestore ? 'Hide' : 'Restore…'}</button>
      </Row>
      {showRestore && (snapshots.length === 0 ? (
        <Row title="No snapshots yet" />
      ) : snapshots.map(s => (
        <Row key={s.id} title={new Date(s.ts).toLocaleString()} desc={`${s.label} · ${s.itemCount} items`}>
          <button className={btn(confirmRestoreId === s.id ? 'danger solid' : '')} onClick={() => handleRestore(s.id)}>
            {confirmRestoreId === s.id ? 'Confirm?' : 'Restore'}
          </button>
        </Row>
      )))}
      <Row stack danger title="Replace local with cloud" desc="Discards anything on this device that isn’t in the cloud. Shows a preview first.">
        <button className={btn('danger')} onClick={handlePullReplacePreview} disabled={pullBusy}>Preview replace…</button>
      </Row>
      {pullPreview && (
        <div className="st-block">
          <div className="st-txt"><small>Cloud vs local item counts. After Replace, your local data becomes the cloud column. A snapshot is saved first so you can restore.</small></div>
          <table className="st-table">
            <thead><tr><th>domain</th><th className="n">cloud</th><th className="n">local</th></tr></thead>
            <tbody>
              {Object.entries(pullPreview).map(([d, v]) => (
                <tr key={d} className={v.cloud < v.local ? 'loss' : ''}><td>{d}</td><td className="n">{v.cloud}</td><td className="n">{v.local}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="st-ctl">
            <button className={btn('danger solid')} onClick={handlePullReplaceConfirm} disabled={pullBusy}>Replace local with cloud</button>
            <button className={btn('')} onClick={() => setPullPreview(null)}>Cancel</button>
          </div>
        </div>
      )}
    </>
  );

  const account = (
    <section className="st-section" id="st-account">
      <h3>Account &amp; sync</h3><p>Your data syncs automatically.</p>
      {firebaseError ? (
        <div className="st-group danger"><Row danger title="Cloud sync unavailable" desc={firebaseError} /></div>
      ) : user ? (
        <>
          <div className="st-group">
            <div className="st-row">
              <span className="st-avatar">{user.photoURL ? <img src={user.photoURL} alt="" /> : (user.displayName || user.email || 'U')[0].toUpperCase()}</span>
              <div className="st-txt">
                <b>{user.displayName || user.email?.split('@')[0] || 'User'}</b>
                <small>{user.email}</small>
                {syncError && <small className="st-err">{syncError}</small>}
              </div>
              <div className="st-ctl"><button className={btn('')} onClick={signOut}>Sign out</button></div>
            </div>
            {!isDesktop && (
              <button className="st-row link" onClick={() => { refreshSnapshots(); setPage('recovery'); }}>
                <div className="st-txt"><b>Recovery tools</b><small>If this device and the cloud disagree</small></div>
                <span className="st-val">{chevron}</span>
              </button>
            )}
          </div>
          {isDesktop && (
            <details className="st-details">
              <summary>Recovery tools <small>— only if this device and the cloud disagree</small>{chevron}</summary>
              {recoveryRows}
            </details>
          )}
        </>
      ) : (
        <div className="st-group">
          <div className="st-block">
            <div className="st-txt st-txt-head"><b>{isSignUp ? 'Create an account' : 'Sign in'} to sync across devices</b></div>
            <form className="st-form" onSubmit={handleEmailSignIn}>
              <input className="st-input" type="email" placeholder="Email" value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} autoComplete="email" />
              <input className="st-input" type="password" placeholder="Password" value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} autoComplete={isSignUp ? 'new-password' : 'current-password'} />
              <button className={btn('primary')} type="submit" disabled={syncing}>
                {syncing ? 'Please wait...' : isSignUp ? 'Create Account' : 'Sign In'}
              </button>
              <button className={btn('')} type="button" onClick={signInWithGoogle} disabled={syncing}>Continue with Google</button>
              <button className="st-linkbtn" type="button" onClick={() => { setIsSignUp(!isSignUp); if (setAuthError) setAuthError(null); }}>
                {isSignUp ? 'Already have an account? Sign in' : "Don't have an account? Create one"}
              </button>
              {!isSignUp && <button className="st-linkbtn" type="button" onClick={handleForgotPassword} disabled={syncing}>Forgot password?</button>}
            </form>
            {authError && <div className="st-err">{authError}</div>}
          </div>
        </div>
      )}
    </section>
  );

  const garminConnected = garminSync.serverAvailable && garminSync.authenticated && !garminSync.mfaRequired;
  const integrations = GARMIN_SYNC_ENABLED && (
    <section className="st-section" id="st-integrations">
      <h3>Integrations</h3><p>Sources that feed Progress.</p>
      <div className="st-group">
        <Row
          stack={garminConnected}
          title={<>Garmin <span className={`st-tag ${garminConnected ? 'ok' : garminSync.serverAvailable ? 'wait' : ''}`}>
            {garminConnected ? 'Connected' : !garminSync.serverAvailable ? 'Server not detected' : garminSync.mfaRequired ? 'MFA code required' : 'Sign in'}
          </span></>}
          desc={garminConnected
            ? `Sleep data${garminSync.lastSync ? ` · last synced ${garminAgo()}` : ''}`
            : !garminSync.serverAvailable ? 'Start the garmy server on this machine to sync sleep data.' : 'Sleep data'}
        >
          {garminConnected && (garminSync.syncing ? <span className="st-val">Syncing…</span> : (
            <>
              <button className={btn('ghost')} onClick={() => garminSync.logout()}>Disconnect</button>
              <button className={btn('')} onClick={() => garminSync.syncNow()}>Sync now</button>
            </>
          ))}
        </Row>
        {garminSync.serverAvailable && !garminSync.authenticated && !garminSync.mfaRequired && (
          <div className="st-block">
            <form className="st-form" onSubmit={async (e) => {
              e.preventDefault();
              await garminSync.login(garminEmail, garminPassword);
              setGarminPassword('');
            }}>
              <input className="st-input" type="email" placeholder="Garmin email" value={garminEmail} onChange={e => setGarminEmail(e.target.value)} />
              <input className="st-input" type="password" placeholder="Password" value={garminPassword} onChange={e => setGarminPassword(e.target.value)} />
              <button className={btn('primary')} type="submit">Log In</button>
            </form>
          </div>
        )}
        {garminSync.serverAvailable && garminSync.mfaRequired && (
          <div className="st-block">
            <form className="st-form" onSubmit={async (e) => {
              e.preventDefault();
              await garminSync.submitMfa(garminMfaCode);
              setGarminMfaCode('');
            }}>
              <input className="st-input" type="text" inputMode="numeric" pattern="[0-9]*" placeholder="Enter MFA code" value={garminMfaCode} onChange={e => setGarminMfaCode(e.target.value)} autoFocus />
              <div className="st-ctl">
                <button className={btn('primary')} type="submit">Submit</button>
                <button className={btn('')} type="button" onClick={() => { garminSync.logout(); setGarminMfaCode(''); }}>Cancel</button>
              </div>
            </form>
          </div>
        )}
        {garminSync.error && <div className="st-block st-err flush">{garminSync.error}</div>}
      </div>
    </section>
  );

  const dangerRows = (
    <>
      <Row stack danger title="Clear all entries" desc="Keeps your symptom and protocol lists; deletes every logged day and note.">
        {confirmClearData ? (
          <>
            <button className={btn('')} onClick={() => setConfirmClearData(false)}>Cancel</button>
            <button className={btn('danger solid')} onClick={clearAllData}>Confirm clear</button>
          </>
        ) : <button className={btn('danger')} onClick={clearAllData}>Clear entries…</button>}
      </Row>
      <Row stack danger title="Full reset" desc="Removes everything on this device.">
        {confirmFullReset ? (
          <>
            <button className={btn('')} onClick={() => setConfirmFullReset(false)}>Cancel</button>
            <button className={btn('danger solid')} onClick={fullReset}>Confirm reset</button>
          </>
        ) : <button className={btn('danger')} onClick={fullReset}>Reset…</button>}
      </Row>
    </>
  );

  const about = (
    <div className="st-about">
      v{APP_VERSION} · {isStandalone() ? 'Home Screen App' : 'Browser'}<br />
      <button onClick={checkForUpdates} disabled={checkingForUpdates}>{checkingForUpdates ? 'Checking…' : 'Check for updates'}</button>
    </div>
  );

  const data = (
    <section className="st-section" id="st-data">
      <h3>Data</h3><p>Everything that gets data out, brings it back, or removes it.</p>
      <div className="st-sub">Export</div>
      <div className="st-group">
        <Row stack title="Copy for AI chat" desc="Copies a longer range of data right now, formatted for pasting into an AI chat.">
          {[30, 60, 90].map(days => <button key={days} className={btn('')} onClick={() => copyForAI(days)}>{days}d</button>)}
        </Row>
        <Row title="Custom export" desc="Pick date range, sections and format.">
          <button className={btn('')} onClick={() => { setShowSettings(false); setShowExport(true); }}>Open export…</button>
        </Row>
        <Row stack title="Backup file" desc="Full JSON backup of everything on this device. Loading merges in anything missing.">
          <button className={btn('ghost')} onClick={() => fileInputRef.current?.click()}>Load backup…</button>
          <button className={btn('')} onClick={backupToFile}>Save backup</button>
        </Row>
        <input ref={fileInputRef} type="file" accept="application/json,.json,*/*" onChange={restoreFromFile} className="u-none" />
      </div>
      {recentlyDeleted.length > 0 && (
        <>
          <div className="st-sub">Recently deleted · kept {RETENTION_DAYS} days</div>
          <div className="st-group">
            {recentlyDeleted.map(({ kind, label, item, entryCount, daysLeft }) => (
              <div className="st-row" key={`${kind}-${item.id}`}>
                <div className="st-txt">
                  <b>{item.name}</b>
                  <small className={daysLeft <= 7 ? 'warn' : ''}>{label} · {entryCount} {entryCount === 1 ? 'entry' : 'entries'} · purges in {daysLeft} {daysLeft === 1 ? 'day' : 'days'}</small>
                </div>
                <div className="st-ctl">
                  <button
                    className={btn('ghost danger')}
                    onClick={() => {
                      if (confirm(`Permanently delete “${item.name}” and its ${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}? This can't be undone.`)) {
                        onDeleteNow(kind, item);
                        haptic('medium');
                      }
                    }}
                  >
                    Delete now
                  </button>
                  <button className={btn('')} onClick={() => { onRestoreDeleted(kind, item); haptic('light'); }}>Bring back</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
      <div className="st-sub">Tools</div>
      <div className="st-group">
        <Row title="Merge supplements" desc="Combine two duplicates and their history into one.">
          <button className={btn('')} onClick={() => { setShowMergeModal(true); setMergeTarget(''); setMergeSource(''); setMergeStrategy('sum'); setConfirmMerge(false); haptic('light'); }}>Merge…</button>
        </Row>
      </div>
      {isDesktop ? (
        <details className="st-details danger">
          <summary>Danger zone{chevron}</summary>
          {dangerRows}
        </details>
      ) : (
        <>
          <div className="st-sub danger">Danger zone</div>
          <div className="st-group danger">{dangerRows}</div>
        </>
      )}
    </section>
  );

  const RAIL = [
    ['st-general', 'General', <><path d="M4 6h10M18 6h2M4 12h2M10 12h10M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="8" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>],
    ['st-account', 'Account & sync', <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>],
    ['st-integrations', 'Integrations', <path d="M9 7V2M15 7V2M6 7h12v5a6 6 0 0 1-12 0zM12 18v4" />],
    ['st-data', 'Data', <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>],
  ].filter(([id]) => GARMIN_SYNC_ENABLED || id !== 'st-integrations');
  const pageTitle = { main: 'Settings', data: 'Data', recovery: 'Recovery tools' }[page];

  const page_ = (
    <div ref={isDesktop ? undefined : rootRef} className={`st ${isDesktop ? 'desktop' : 'u-screen mobile'}`}>
      {/* Phone: "‹ Back" link (up one page, or out of Settings), the page name centered, sync right */}
      {!isDesktop ? (
        <NavBar
          className="st-nav"
          back={page !== 'main' ? () => setPage('main') : () => setShowSettings(false)}
          backLabel={page !== 'main' ? 'Settings' : backLabel}
          title={pageTitle}
        >
          {user && !firebaseError && page === 'main' && (
            <>
              <span className={`st-status ${syncing ? 'busy' : syncError ? 'err' : ''}`}><i />{syncLabel}</span>
              <button
                className={btn('primary')}
                disabled={syncing}
                onClick={async () => {
                  if (onForcePush) {
                    await onForcePush();
                    setLastAction('Data pushed to cloud');
                  }
                }}
              >
                Sync now
              </button>
            </>
          )}
        </NavBar>
      ) : (
      <div className={isDesktop ? 'st-bar' : 'u-bar st-bar'}>
        <div className="dn-wrap">
          {/* Back goes up one page; the X always leaves Settings */}
          {!isDesktop && page !== 'main' && <button className="u-icon" aria-label="Back" onClick={() => setPage('main')}><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6" /></svg></button>}
          <h2>{isDesktop ? 'Settings' : pageTitle}</h2>
          {user && !firebaseError && page === 'main' && (
            <>
              <span className={`st-status ${syncing ? 'busy' : syncError ? 'err' : ''}`}><i />{syncLabel}</span>
              <button
                className={btn('primary')}
                disabled={syncing}
                onClick={async () => {
                  if (onForcePush) {
                    await onForcePush();
                    setLastAction('Data pushed to cloud');
                  }
                }}
              >
                Sync now
              </button>
            </>
          )}
          <CloseButton label="Close settings" onClick={() => setShowSettings(false)} />
        </div>
      </div>
      )}

      <div className="st-body" ref={bodyRef}>
        <div className="st-grid">
          {isDesktop ? (
            <>
              <nav className="st-rail">
                {RAIL.map(([id, label, icon]) => (
                  <button key={id} className={activeSection === id ? 'on' : ''} onClick={() => goToSection(id)}>
                    <svg viewBox="0 0 24 24">{icon}</svg>{label}
                  </button>
                ))}
                {about}
              </nav>
              <div>{general}{account}{integrations}{data}</div>
            </>
          ) : page === 'main' ? (
            <>
              {account}{general}{integrations}
              <section className="st-section">
                <h3>Data</h3>
                <div className="st-group">
                  <button className="st-row link" onClick={() => setPage('data')}>
                    <div className="st-txt"><b>Export, backups &amp; deleted items</b></div>
                    <span className="st-val">{recentlyDeleted.length > 0 && `${recentlyDeleted.length} deleted`}{chevron}</span>
                  </button>
                </div>
              </section>
              <section className="st-section">
                <h3>App</h3>
                <div className="st-group">
                  <Row title="Update app" desc={`v${APP_VERSION} · ${isStandalone() ? 'Home Screen App' : 'Browser'}`}>
                    <button className={btn('')} onClick={checkForUpdates} disabled={checkingForUpdates}>{checkingForUpdates ? 'Updating…' : 'Update'}</button>
                  </Row>
                  {onShowGuide && (
                    <Row title="Getting started guide" desc="The welcome and a week of tips, as a new person sees them.">
                      <button className={btn('')} onClick={onShowGuide}>Show again</button>
                    </Row>
                  )}
                </div>
              </section>
            </>
          ) : page === 'data' ? (
            <>{data}</>
          ) : (
            <section className="st-section st-pad"><div className="st-group">{recoveryRows}</div></section>
          )}
        </div>
      </div>
      {/* Modals */}
      {showMergeModal && (() => {
        const blocked = !mergeTarget || !mergeSource || mergeTarget === mergeSource;
        const targetItem = (stackItems || []).find(i => i.id === mergeTarget);
        const sourceItem = (stackItems || []).find(i => i.id === mergeSource);
        const unitMismatch = targetItem && sourceItem && (targetItem.unit || 'mg') !== (sourceItem.unit || 'mg');
        const sorted = (stackItems || []).slice().sort((a, b) => a.name.localeCompare(b.name));
        return (
          <div className="u-modal" onClick={() => setShowMergeModal(false)}>
            <div className="u-dialog" role="dialog" aria-label="Merge supplements" onClick={(e) => e.stopPropagation()}>
              <h3>Merge supplements</h3>
              <label className="u-label" htmlFor="st-merge-target">Keep (target)</label>
              <select id="st-merge-target" className="u-input" value={mergeTarget}
                onChange={(e) => { setMergeTarget(e.target.value); if (e.target.value === mergeSource) setMergeSource(''); setConfirmMerge(false); }}>
                <option value="">Select supplement to keep...</option>
                {sorted.map(item => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' (removed)'}</option>)}
              </select>
              <label className="u-label" htmlFor="st-merge-source">Merge & delete (source)</label>
              <select id="st-merge-source" className="u-input" value={mergeSource}
                onChange={(e) => { setMergeSource(e.target.value); setConfirmMerge(false); }}>
                <option value="">Select supplement to merge...</option>
                {sorted.filter(i => i.id !== mergeTarget).map(item => <option key={item.id} value={item.id}>{item.name}{item.active ? '' : ' (removed)'}</option>)}
              </select>
              <span className="u-label">When both have entries on the same day</span>
              <div className="u-seg">
                {['sum', 'higher'].map(s => (
                  <button key={s} type="button" className={mergeStrategy === s ? 'on' : ''} onClick={() => setMergeStrategy(s)}>{s === 'sum' ? 'Sum doses' : 'Keep higher'}</button>
                ))}
              </div>
              {mergePreview && (
                <div className="u-box">
                  <div>{mergePreview.sourceEntryCount} entries will be moved</div>
                  {mergePreview.conflictCount > 0 && (
                    <div className="u-warn">
                      {mergePreview.conflictCount} date conflict{mergePreview.conflictCount > 1 ? 's' : ''} ({mergeStrategy === 'sum' ? 'doses will be summed' : 'higher dose kept'})
                    </div>
                  )}
                  {unitMismatch && <div className="u-warn">Warning: different units ({targetItem.unit || 'mg'} vs {sourceItem.unit || 'mg'})</div>}
                  <div className="u-bad">&quot;{sourceItem?.name}&quot; will be permanently deleted</div>
                </div>
              )}
              <div className="u-acts">
                <button type="button" className="u-btn sm ghost" onClick={() => setShowMergeModal(false)}>Cancel</button>
                <button
                  type="button"
                  className={`u-btn sm ${confirmMerge ? 'danger solid' : 'primary'}`}
                  disabled={blocked}
                  onClick={() => {
                    if (blocked) return;
                    if (!confirmMerge) { setConfirmMerge(true); return; }
                    const result = mergeSupplements(stackItems, stackEntries, mergeTarget, mergeSource, mergeStrategy);
                    setStackItems(() => result.stackItems);
                    setStackEntries(() => result.stackEntries);
                    setShowMergeModal(false);
                    setLastAction(`Merged "${sourceItem?.name}" into "${targetItem?.name}" (${mergePreview?.sourceEntryCount || 0} entries moved)`);
                    haptic('success');
                  }}
                >
                  {confirmMerge ? 'Confirm merge' : 'Merge'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
  // Phone: portalled to <body> so Progress's pinned range bar (and anything else fixed inside the
  // app's scroll container) can't paint over it
  return isDesktop ? page_ : createPortal(page_, document.body);
}
