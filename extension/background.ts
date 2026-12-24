import { activePins, badgeText, countdown } from '../src/app/features/countdowns';

// ---- Right-click on selected text ----

chrome.contextMenus.onClicked.addListener(async ({ selectionText }) => {
  await chrome.storage.session.set({ text: selectionText });
  // Windows without a toolbar (installed apps) can't show the popup
  await chrome.action.openPopup().catch(() => chrome.windows.create({ url: 'popup.html', type: 'popup', width: 400, height: 620 }));
});

// ---- The soonest countdown on the toolbar button ----

async function updateBadge() {
  // Saved by the popup, as its localStorage can't be read here
  const { pins = [] } = await chrome.storage.local.get('pins');
  const [next] = activePins(pins);
  await chrome.action.setBadgeBackgroundColor({ color: '#2563eb' }); // --primary
  await chrome.action.setBadgeText({ text: next ? badgeText(next) : '' });
  await chrome.action.setTitle({ title: next ? `${next.title}: ${countdown(next)}` : 'Yearly' });
}

const start = () => {
  chrome.alarms.create('badge', { periodInMinutes: 5 });
  updateBadge();
};
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: 'add', title: 'Add “%s” to Yearly', contexts: ['selection'] });
  start();
});
chrome.runtime.onStartup.addListener(start);
chrome.alarms.onAlarm.addListener(updateBadge);
chrome.storage.onChanged.addListener(updateBadge);
