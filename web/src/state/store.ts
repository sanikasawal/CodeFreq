// src/state/store.ts
// Zustand UI store (PLAN.md §9.3). Drives both screens: the dial/main screen and
// the station "On Air" page. CLIENT-SAFE — imports only @/lib/types + @/lib/demoData.
//
// The <audio> element is kept as a MODULE-LEVEL ref (not store state) so that the
// BroadcastPlayer can play/seek/duck without triggering re-renders of every
// subscriber. Use getAudioEl()/setAudioEl() to wire it; the store never stores it.

import { create } from "zustand";
import type {
  Station,
  BroadcastSegment,
  BroadcastItem,
  StationMode,
} from "@/lib/types";
import { DEMO_STATIONS } from "@/lib/demoData";

export type PlayerStatus =
  | "idle"
  | "loading"
  | "playing"
  | "ducked"
  | "paused"
  | "stopped";

export type CallStatus = "idle" | "connecting" | "live";

/** Demo fidelity level mirrors NEXT_PUBLIC_DEMO_LEVEL (PLAN.md §11). */
export type DemoLevel = "best" | "safe" | "emergency";

// ---------------------------------------------------------------------------
// Module-level <audio> ref — lives OUTSIDE React render to avoid churn.
// ---------------------------------------------------------------------------
let audioEl: HTMLAudioElement | null = null;
/** Register the single broadcast <audio> element (called once by BroadcastPlayer). */
export function setAudioEl(el: HTMLAudioElement | null): void {
  audioEl = el;
}
/** Read the current broadcast <audio> element (null until BroadcastPlayer mounts). */
export function getAudioEl(): HTMLAudioElement | null {
  return audioEl;
}

export type UIState = {
  // --- stations ---
  stations: Station[];
  currentStationId: string | null;

  // --- broadcast queue / player ---
  broadcastQueue: BroadcastSegment[];
  currentSegmentIndex: number;
  playerStatus: PlayerStatus;

  // --- call-in ---
  callStatus: CallStatus;

  // --- lens / mode ---
  mode: StationMode;

  // --- station feed (broadcasts + drops + ticker) ---
  feed: BroadcastItem[];

  // --- misc ---
  transcriptMode: boolean;
  demoLevel: DemoLevel;
};

export type UIActions = {
  selectStation: (stationId: string | null) => void;
  setStations: (stations: Station[]) => void;
  setQueue: (segments: BroadcastSegment[]) => void;
  /** Set the lens/mode and mark the player as loading the new queue. */
  goLive: (mode: StationMode) => void;
  setMode: (mode: StationMode) => void;
  /** Advance to the next segment; clamps + stops at the end of the queue. */
  advanceSegment: () => void;
  /** Jump to a specific segment index (clamped). */
  setSegmentIndex: (index: number) => void;
  setPlayerStatus: (status: PlayerStatus) => void;
  setCallStatus: (status: CallStatus) => void;
  stop: () => void;
  /** Duck the broadcast for a call-in (lowers volume; status -> 'ducked'). */
  duckForCall: () => void;
  /** Resume the broadcast after a call ends (restores volume + 'playing'). */
  resumeAfterCall: () => void;
  /** Append an item to the station feed (newest last). */
  addFeedItem: (item: BroadcastItem) => void;
  setTranscriptMode: (on: boolean) => void;
};

export type UIStore = UIState & UIActions;

const DEMO_LEVEL: DemoLevel =
  (process.env.NEXT_PUBLIC_DEMO_LEVEL as DemoLevel) ?? "safe";

export const useUIStore = create<UIStore>((set, get) => ({
  // --- initial state (seeded from demo data so the UI renders before any fetch) ---
  stations: DEMO_STATIONS,
  currentStationId: null,
  broadcastQueue: [],
  currentSegmentIndex: 0,
  playerStatus: "idle",
  callStatus: "idle",
  mode: "default",
  feed: [],
  transcriptMode: false,
  demoLevel: DEMO_LEVEL,

  // --- actions ---
  selectStation: (stationId) =>
    set({
      currentStationId: stationId,
      // selecting a station resets the player to a clean idle state
      broadcastQueue: [],
      currentSegmentIndex: 0,
      playerStatus: "idle",
    }),

  setStations: (stations) => set({ stations }),

  setQueue: (segments) =>
    set({
      broadcastQueue: segments,
      currentSegmentIndex: 0,
    }),

  goLive: (mode) =>
    set({
      mode,
      currentSegmentIndex: 0,
      playerStatus: "loading",
    }),

  setMode: (mode) => set({ mode }),

  advanceSegment: () => {
    const { currentSegmentIndex, broadcastQueue } = get();
    const next = currentSegmentIndex + 1;
    if (next >= broadcastQueue.length) {
      set({ playerStatus: "stopped" });
      return;
    }
    set({ currentSegmentIndex: next });
  },

  setSegmentIndex: (index) => {
    const { broadcastQueue } = get();
    const clamped = Math.min(
      Math.max(index, 0),
      Math.max(broadcastQueue.length - 1, 0),
    );
    set({ currentSegmentIndex: clamped });
  },

  setPlayerStatus: (status) => set({ playerStatus: status }),

  setCallStatus: (status) => set({ callStatus: status }),

  stop: () => {
    const el = getAudioEl();
    if (el) {
      el.pause();
      try {
        el.currentTime = 0;
      } catch {
        /* ignore: not always seekable */
      }
    }
    set({ playerStatus: "stopped" });
  },

  duckForCall: () => {
    const el = getAudioEl();
    if (el) el.volume = 0.15;
    set({ playerStatus: "ducked", callStatus: "live" });
  },

  resumeAfterCall: () => {
    const el = getAudioEl();
    if (el) el.volume = 1;
    set({ playerStatus: "playing", callStatus: "idle" });
  },

  addFeedItem: (item) => set((s) => ({ feed: [...s.feed, item] })),

  setTranscriptMode: (on) => set({ transcriptMode: on }),
}));

/** Convenience selector: the currently tuned Station object (or null). */
export function selectCurrentStation(s: UIStore): Station | null {
  if (!s.currentStationId) return null;
  return s.stations.find((st) => st.id === s.currentStationId) ?? null;
}

/** Convenience selector: the active broadcast segment (or null). */
export function selectActiveSegment(s: UIStore): BroadcastSegment | null {
  return s.broadcastQueue[s.currentSegmentIndex] ?? null;
}
