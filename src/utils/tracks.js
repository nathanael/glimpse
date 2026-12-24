// What someone chose to track, asked in the welcome: any mix of symptoms, wellbeing, supplements
// and habits. It decides what Manage leads with and what the check-in asks. Stored on this device.
// Nothing stored means everything (anyone who used the app before the welcome asked).

export const TRACKS_KEY = 'glimpse_tracks_v1';
export const TRACK_IDS = ['symptoms', 'wellbeing', 'supplements', 'habits'];
export const ALL_TRACKS = Object.fromEntries(TRACK_IDS.map((id) => [id, true]));
export const DEFAULT_PICKS = { symptoms: true, wellbeing: false, supplements: true, habits: false };

export const tracksOf = (saved) => (saved && typeof saved === 'object' ? { ...ALL_TRACKS, ...saved } : ALL_TRACKS);

// The check-in asks only what's tracked. Morning leaves the pills question off (checkinBlocks' default).
export const blocksForTracks = (t) => {
  const asks = { symptoms: !!t.symptoms, wellbeing: !!t.wellbeing, habits: !!t.habits };
  return {
    morning: { ...asks, supplements: false },
    evening: { ...asks, supplements: !!t.supplements },
    daily: { ...asks, supplements: !!t.supplements },
  };
};

// Starting to track one later: on in Manage, and on in every check-in that would ask it
export const addTrack = (saved, id, blocks) => {
  const tracks = { ...tracksOf(saved), [id]: true };
  const next = { ...(blocks || {}) };
  ['morning', 'evening', 'daily'].forEach((p) => {
    if (id === 'supplements' && p === 'morning') return;
    next[p] = { ...(next[p] || {}), [id]: true };
  });
  return { tracks, blocks: next };
};
