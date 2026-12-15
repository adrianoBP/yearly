import { provideZoneChangeDetection } from "@angular/core";
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { AppComponent } from './app/app.component';

// --dpr lets CSS size things in whole screen pixels (event lines); zoom and moving to another screen change it
const trackPixelRatio = () => {
  document.documentElement.style.setProperty('--dpr', String(devicePixelRatio));
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', trackPixelRatio, { once: true });
};
trackPixelRatio();

bootstrapApplication(AppComponent, {...appConfig, providers: [provideZoneChangeDetection(), ...appConfig.providers]}).catch((err) =>
  console.error(err)
);
