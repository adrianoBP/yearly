import { Injectable, signal } from '@angular/core';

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

  setSettings(settings: Settings) {
    this.settings = settings;
    localStorage.setItem('settings', JSON.stringify(this.settings));
    this.version.update((n) => n + 1);
  }
}
