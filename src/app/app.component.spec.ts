import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { AppComponent } from './app.component';
import { AuthService } from './services/api/auth.service';
import { UtilService } from './services/util.service';
import { WindowsService } from './windows/windows.service';

describe('AppComponent', () => {
  const windowOpen = signal(false);

  const setUp = () => {
    const swUpdate = { isEnabled: true, versionUpdates: new Subject<{ type: string }>(), checkForUpdate: vi.fn().mockResolvedValue(false) };
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [provideRouter([]), { provide: SwUpdate, useValue: swUpdate }, { provide: WindowsService, useValue: { anyWindowOpen: windowOpen } }, { provide: AuthService, useValue: {} }, { provide: UtilService, useValue: new UtilService('1', false, 'id', 'scopes', '') }],
    });
    const fixture = TestBed.createComponent(AppComponent);
    const card = () => {
      fixture.detectChanges();
      return (fixture.nativeElement as HTMLElement).querySelector('[aria-labelledby="update-title"]');
    };
    return { swUpdate, card };
  };

  afterEach(() => vi.useRealTimers());

  it('looks for a new version when the app comes back on screen', () => {
    const { swUpdate } = setUp();

    document.dispatchEvent(new Event('visibilitychange'));
    expect(document.visibilityState).toBe('visible');
    expect(swUpdate.checkForUpdate).toHaveBeenCalledTimes(1);
  });

  it('keeps looking for a new version while the app stays open', () => {
    vi.useFakeTimers();
    const { swUpdate } = setUp();

    vi.advanceTimersByTime(4 * 60_000);
    expect(swUpdate.checkForUpdate).toHaveBeenCalledTimes(2);
  });

  it('says when a new version is ready, once no panel is open, until Later', () => {
    windowOpen.set(true);
    const { swUpdate, card } = setUp();
    swUpdate.versionUpdates.next({ type: 'VERSION_DETECTED' });
    swUpdate.versionUpdates.next({ type: 'VERSION_READY' });
    expect(card()).toBeNull();

    windowOpen.set(false);
    expect(card()?.textContent).toContain('A new version of Yearly is ready');

    card()!.querySelector('button')!.click();
    expect(card()).toBeNull();

    // The next deploy is news again
    swUpdate.versionUpdates.next({ type: 'VERSION_READY' });
    expect(card()).not.toBeNull();
  });
});
