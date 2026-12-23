import { Injector } from '@angular/core';
import { Router } from '@angular/router';
import { GoogleAuthService } from '../google/auth.service';
import { IntegrationsService } from '../integrations.service';
import { SettingsService } from '../settings.service';
import { SyncService } from '../sync.service';
import { UtilService } from '../util.service';
import { AuthService } from './auth.service';
import { UserService } from './user.service';

describe('AuthService.logOut', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it('leaves nothing the next account on this browser would copy to its own Drive, or see', () => {
    for (const name of ['apiKeys', 'apiUsage', 'apiUsageOtherDevices', 'apiCache', 'deviceId', 'routeChoices']) localStorage.setItem(name, '{}');
    localStorage.setItem('settings', JSON.stringify({ calendars: [{ id: 'me', allowed: true }], homeAddress: '1 High St' }));

    const util = { mockData: false } as UtilService;
    const services = new Map<unknown, unknown>([
      [UtilService, util],
      [GoogleAuthService, { logOut: () => {} }],
      [SettingsService, new SettingsService()],
    ]);
    const injector = { get: (type: unknown) => services.get(type) } as Injector;
    services.set(SyncService, new SyncService(injector, { forget: IntegrationsService.prototype.forget } as IntegrationsService, util));
    new AuthService(injector, {} as UserService, { navigate: () => {} } as unknown as Router).logOut();

    expect(Object.keys(localStorage)).toEqual(['settings']);
    // The choice of calendars isn't in Drive, so it stays
    const settings = JSON.parse(localStorage.getItem('settings')!);
    expect(settings.calendars).toEqual([{ id: 'me', allowed: true }]);
    expect(settings.homeAddress).toBeUndefined();
  });
});
