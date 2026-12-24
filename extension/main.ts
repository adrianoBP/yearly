import { provideHttpClient, withXhr } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { CalendarService } from '../src/app/services/api/calendar.service';
import { UserService } from '../src/app/services/api/user.service';
import { CountdownsService } from '../src/app/services/countdowns.service';
import { GoogleAuthService } from '../src/app/services/google/auth.service';
import { MockAuthService } from '../src/app/services/mock/auth.service';
import { SettingsService } from '../src/app/services/settings.service';
import { UtilService } from '../src/app/services/util.service';
import { ChromeAuthService } from './chrome-auth.service';
import { PopupComponent } from './popup.component';

// Until the manifest has a Google client (README.md), it runs on Yearly's sample year and saves nothing
const sample = !chrome.runtime.getManifest().oauth2;

bootstrapApplication(PopupComponent, {
  providers: [
    { provide: 'version', useValue: '' },
    { provide: 'mockData', useValue: sample },
    { provide: 'googleClientId', useValue: '' },
    { provide: 'googleLoginScopes', useValue: '' },
    { provide: 'serverUrl', useValue: '' },
    sample ? { provide: GoogleAuthService, useExisting: MockAuthService } : { provide: GoogleAuthService, useClass: ChromeAuthService },
    provideHttpClient(withXhr()),
    UtilService,
    UserService,
    CalendarService,
    SettingsService,
    CountdownsService,
  ],
}).catch(console.error);
