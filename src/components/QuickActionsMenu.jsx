import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { formatDate, updateApp } from '../utils/helpers';
import { solar } from './solarIcons';
import { APP_VERSION } from '../version';

const icons = {
  note: solar.note,
  list: solar.edit,
  yesterday: solar.yesterday,
  copy: solar.copy,
  gear: solar.gear,
  trash: solar.trash,
  bolt: solar.bolt,
  refresh: solar.refresh,
  heart: solar.heart,
  plan: solar.yesterday,
};

// The one mobile overflow. Ordered for the thumb: rare and destructive at the top,
// the actions used most (rapid entry, notes) at the bottom next to the ⋯ button.
export default function QuickActionsMenu({
  appMode,
  showInsights,
  selectedDate,
  onClose,
  // Symptoms page actions
  onCopyData,
  copyDays,
  onEditNote,
  onClearSymptoms,
  onRapidEntry,
  // Stack page actions
  onClear,
  onEditProtocol,
  onOpenPlan,
  planHint,
  // Every tab
  onBloodPressure,
  bloodPressureHint,
  // Common
  onOpenSettings,
}) {
  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const currentVersion = `v${APP_VERSION}`;

  const tab = showInsights ? 'insights' : appMode === 'home' ? 'home' : appMode === 'symptoms' ? 'symptoms' : 'protocol';
  const Item = ({ icon, label, hint, danger, primary, onClick }) => (
    <button className={danger ? 'danger' : primary ? 'primary' : ''} onClick={() => { onClick(); onClose(); }}>
      <svg viewBox="0 0 24 24">{icons[icon]}</svg>{label}{hint && <small>{hint}</small>}
    </button>
  );

  // Portalled to <body>: iOS paints fixed layers inside the app's scroll container in DOM order,
  // so Progress's pinned W/M/3M/6M bar covered the sheet whatever its z-index.
  return createPortal(
    <>
      <div className="mn-dim" onClick={onClose} />
      <div className="mn-sheet" role="menu">
        <h6 className="u-sec">
          {tab === 'insights' ? 'Progress' : tab === 'home' ? `Home · ${formatDate(selectedDate)}` : `${tab === 'symptoms' ? 'Tracking' : 'Protocol'} · ${formatDate(selectedDate)}`}
          <span>{currentVersion}</span>
        </h6>
        {tab === 'home' && <Item icon="refresh" label="Update app" onClick={updateApp} />}
        {tab !== 'insights' && tab !== 'home' && <Item icon="trash" label="Clear day" danger onClick={tab === 'symptoms' ? onClearSymptoms : onClear} />}
        <Item icon="gear" label="Settings" onClick={onOpenSettings} />
        <hr />
        <Item icon="copy" label="Copy for AI" hint={`${copyDays} days`} onClick={onCopyData} />
        {tab === 'protocol' && <Item icon="list" label="Edit protocol" onClick={onEditProtocol} />}
        {onOpenPlan && <Item icon="plan" label="Protocol plan" hint={planHint} onClick={onOpenPlan} />}
      </div>
    </>,
    document.body,
  );
}
