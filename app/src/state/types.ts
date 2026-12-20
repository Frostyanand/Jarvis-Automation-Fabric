export type Mode = "command" | "companion";
export type Theme = "light" | "dark";

/** Phases the Command core visual reacts to. */
export type CommandPhase = "idle" | "listening" | "thinking" | "streaming" | "acting";

/**
 * Phases the Companion scene reacts to. Any scene renderer (built-in SVG,
 * a future Rive/Live2D/VRM adapter) only needs to understand these.
 */
export type CompanionPhase =
  | "idle"
  | "notified" // phone buzzes, she notices
  | "reading" // reads your message
  | "thinking" // model is thinking (hides time-to-first-token)
  | "typing" // reply is streaming in
  | "sent"; // she taps send, message appears

export type IdleActivity = "sleeping" | "music" | "scrolling" | "reading";

export interface Delegation {
  id: string;
  module: string; // e.g. "cli-bridge"
  title: string;
  status: "queued" | "running" | "done" | "error";
  progress: number; // 0..1
}

export interface VoiceClip {
  path: string;
  durationSec: number;
  status: "transcribing" | "ready" | "error" | "cancelled";
  error?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: number;
  audio?: VoiceClip;
  delegations?: Delegation[];
  reasoning?: string; // model thinking trace (Command)
  pending?: boolean; // still streaming
}

export type TimeOfDay = "auto" | "morning" | "day" | "sunset" | "night";
export type Weather = "clear" | "rain" | "snow";
export type HairStyle = "long" | "bun" | "bob";
export type CommandAccent = "cyan" | "magenta" | "amber";
export type Density = "low" | "medium" | "high";

export interface Settings {
  companionName: string;
  palette: string; // key of PALETTES
  skin: string; // key of SKIN_TONES
  hair: HairStyle;
  timeOfDay: TimeOfDay;
  weather: Weather;
  liveTyping: boolean; // show reply text while she types (vs. on send)
  voiceReplies: boolean; // speak replies aloud using CPU Kokoro (0 MB VRAM)
  commandAccent: CommandAccent;
  particleDensity: Density;
  reducedMotion: boolean;
  autoStartFabric: boolean;
  coreUrl: string;
}

export const DEFAULT_SETTINGS: Settings = {
  companionName: "Mira",
  palette: "strawberry",
  skin: "light",
  hair: "long",
  timeOfDay: "auto",
  weather: "clear",
  liveTyping: false,
  voiceReplies: false,
  commandAccent: "cyan",
  particleDensity: "medium",
  reducedMotion: false,
  autoStartFabric: true,
  coreUrl: "http://127.0.0.1:11440",
};
