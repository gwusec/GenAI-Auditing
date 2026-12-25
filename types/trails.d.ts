// Types for the npm package's public API (src/lib.js). Hand-written: the
// source is JavaScript (TypeScript adoption is ROADMAP Phase 8, decision D2).

import type { JSX } from 'react';

/** A deployment's settings. Every field is optional. */
export interface TrailsSettings {
  /**
   * Where accounts, studies and data live. 'local' (default): in each browser
   * (one machine, e.g. a lab computer). 'supabase': a shared Supabase database.
   */
  backend?: 'local' | 'supabase';
  /** The Supabase project's URL and anon (public) key; required for 'supabase'. */
  supabase?: { url: string; anonKey: string } | null;
  /** Base URL of the TRAILS relay (server/). Default: the page's own origin. */
  relayUrl?: string;
  /** Offer OpenAI / Anthropic / Gemini / vLLM in the study editor. Default: false. */
  commercialConnectors?: boolean;
  /** The relay's DEMO_OLLAMA_MODEL, when it answers the demo's live chat. */
  demoModel?: string;
  /** Offer only the demo: no studies and no accounts. Default: false. */
  demoOnly?: boolean;
}

/** Settings after checking: what the app runs with. */
export interface TrailsConfig {
  readonly backend: 'local' | 'supabase';
  readonly supabase: { readonly url: string; readonly anonKey: string } | null;
  readonly relayUrl: string;
  readonly commercialConnectors: boolean;
  readonly demoModel: string | null;
  readonly demoOnly: boolean;
  /** Settings that can't work; TrailsApp shows them instead of starting. */
  readonly problems: readonly string[];
  readonly warnings: readonly string[];
  readonly source: 'server' | 'build' | 'host';
}

export interface TrailsAppProps {
  config?: TrailsSettings;
  /** 'browser' (default): the current screen is in the URL. 'memory': the URL is left alone. */
  routing?: 'browser' | 'memory';
  /** With browser routing, the path TRAILS lives under, e.g. '/trails'. */
  basePath?: string;
  /** With memory routing, the first screen, e.g. '/join?code=ABC'. */
  initialPath?: string;
  /** Called when an auditor finishes all of a study's conversations. */
  onSessionComplete?: () => void;
}

/** The whole TRAILS platform: start page, investigator dashboard and study editor, auditor sessions, demo. */
export declare function TrailsApp(props: TrailsAppProps): JSX.Element;

/** Check settings the way TrailsApp does (e.g. to show problems before rendering it). */
export declare function createTrailsConfig(
  settings?: TrailsSettings,
  options?: { location?: { origin?: string } },
): TrailsConfig;
