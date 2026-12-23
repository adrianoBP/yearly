import { Injectable, signal } from '@angular/core';
import type { GoogleCalendar } from './google/calendar.service';

export interface CalendarSettings {
  id: string;
  allowed: boolean;
  allowRecurring: boolean;
  allowBirthdays: boolean;
  showDeclinedEvents: boolean;
  /** Kept out of the year view, still in the day panel; missing means shown */
  hideInYear?: boolean;
  /** Notifications for this calendar's events; missing means on */
  notify?: boolean;
}
export interface Settings {
  calendars: CalendarSettings[];
  showDisabledCalendars?: boolean;
  closeAllWindows?: boolean;
  darkMode?: boolean;
  /** Hides the sponsor links in the More menu and Settings; missing means shown */
  hideSponsors?: boolean;
  /** Feature id → switched on; a missing entry means on */
  features?: Record<string, boolean>;
  /** Leave planner: ISO country code (e.g. GB) and optional region (e.g. GB-SCT); also "home" for trip prep */
  holidayCountry?: string;
  holidayRegion?: string | null;
  /** Events this many days ahead have their places looked up for the weather before they're opened; missing means 3 */
  weatherDaysAhead?: number;
  /** Start point for travel times (crowd alerts) */
  homeAddress?: string;
}

/** Country from the browser's locale (en-GB → GB), used until the user picks one */
export function homeCountry(settings: Settings): string {
  return settings.holidayCountry ?? navigator.language.split('-')[1]?.toUpperCase() ?? 'GB';
}

@Injectable()
export class SettingsService {
  constructor() {}

  private settings: Settings = {
    calendars: [],
  };

  /** Bumped on every save; reading settings in a template reads it too, so OnPush views redraw when they change */
  private version = signal(0);

  getSettings(): Settings {
    this.version();
    const storedSettings = localStorage.getItem('settings');
    if (storedSettings) {
      this.settings = JSON.parse(storedSettings);
      if (!this.settings.calendars) this.settings.calendars = [];

      if (!this.settings.hasOwnProperty('showDisabledCalendars'))
        this.settings.showDisabledCalendars = false;

      if (!this.settings.hasOwnProperty('closeAllWindows')) this.settings.closeAllWindows = false;

      if (!this.settings.hasOwnProperty('darkMode')) this.settings.darkMode = false;
    }
    return this.settings;
  }

  /**
   * Adds the calendars that have no settings yet. An account new to this browser starts with the ones ticked in Google
   * Calendar, so its year isn't empty; a calendar added later starts off
   */
  addCalendars(calendars: GoogleCalendar[]): Settings {
    const settings = this.getSettings();
    const known = new Set(settings.calendars.map((c) => c.id));
    const missing = calendars.filter((c) => !known.has(c.id));
    if (!missing.length) return settings;
    const newAccount = missing.length === calendars.length;
    const added = missing.map((c) => ({
      id: c.id,
      allowed: newAccount && !!(c.selected || c.primary),
      allowRecurring: false,
      allowBirthdays: false,
      showDeclinedEvents: false,
    }));
    this.setSettings({ ...settings, calendars: [...settings.calendars, ...added] });
    return this.settings;
  }

  setSettings(settings: Settings) {
    this.settings = settings;
    localStorage.setItem('settings', JSON.stringify(this.settings));
    this.version.update((n) => n + 1);
  }
}
