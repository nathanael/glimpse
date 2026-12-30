import './mobileNav.css';
import { push } from './pageSlide';
import QuickActionsMenu from './QuickActionsMenu';
import DayBar from './DayBar';

// Mobile dock on the Advanced lists and Progress: the list's actions, then the day bar.
// Going back (to Home, Manage, Pills or the check-in) is the "‹" link in the top bar (Header).
export default function BottomNav({
  appMode,
  setAppMode,
  showInsights,
  setShowInsights,
  showSettings,
  setShowSettings,
  setShowExport,
  showQuickActions,
  setShowQuickActions,
  selectedDate,
  // Action handlers
  onCopyData,
  copyDays,
  onEditNote,
  onEditSymptoms,
  onClearSymptoms,
  onRapidEntry,
  onSelectDate,
  dayStatus,          // (date) => 'full' | 'part' | '' for the list on screen
  onClear,
  onEditProtocol,
  onOpenPlan,
  planHint,
  onBloodPressure,
  bloodPressureHint,
  actions,        // { buttons: [{ label, onClick, primary }], onAdd, addLabel }: the list's bar above the tabs
}) {
  const activeTab = showInsights ? 'insights' : appMode === 'home' ? 'home' : appMode === 'symptoms' ? 'symptoms' : 'stack';
  // Home has no dock; leaving it the dock rises into place, coming back it drops away.
  const away = appMode === 'home' && !showInsights;

  return (
    <>
      <div className={`mn-dock${away ? ' away' : ''}`} aria-hidden={away || undefined} inert={away ? '' : undefined}>
        {/* The list's day actions, and its + directly above the ⋯ so it is always in the same spot */}
        {actions && (
          <div className="mn-dock-in mn-acts">
            {actions.buttons.length > 0 ? (
              <div className="mn-acts-in">
                {actions.buttons.map((b) => (
                  <button key={b.label} type="button" className={b.primary ? 'primary' : ''} onClick={b.onClick}>{b.label}</button>
                ))}
              </div>
            ) : <div className="u-grow" />}
            {actions.segment && (
              <div className="mn-acts-in mn-seg" role="tablist" aria-label={actions.segment.label}>
                {actions.segment.options.map((o) => (
                  <button key={o.id} type="button" role="tab" aria-selected={actions.segment.value === o.id} className={actions.segment.value === o.id ? 'on' : ''} onClick={() => actions.segment.onChange(o.id)}>{o.label}</button>
                ))}
              </div>
            )}
            <button type="button" className="u-fab mn-add" aria-label={actions.addLabel} onClick={actions.onAdd}>
              <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          </div>
        )}
        {/* The day bar; Progress has no days (its range bar sits at the bottom instead) */}
        {activeTab !== 'insights' && (
          <div className="mn-dock-in">
            <DayBar
              selectedDate={selectedDate}
              onSelect={onSelectDate}
              status={dayStatus}
            />
          </div>
        )}
      </div>

      {showQuickActions && !showSettings && (
        <QuickActionsMenu
          appMode={appMode}
          showInsights={showInsights}
          selectedDate={selectedDate}
          onClose={() => setShowQuickActions(false)}
          onCopyData={onCopyData}
          copyDays={copyDays}
          onEditNote={onEditNote}
          onEditSymptoms={onEditSymptoms}
          onClearSymptoms={onClearSymptoms}
          onRapidEntry={onRapidEntry}
          onClear={onClear}
          onEditProtocol={onEditProtocol}
          onOpenPlan={onOpenPlan}
          planHint={planHint}
          onBloodPressure={onBloodPressure}
          bloodPressureHint={bloodPressureHint}
          onOpenSettings={push(() => {
            setShowSettings(true);
            setShowQuickActions(false);
          })}
        />
      )}
    </>
  );
}
