/** Runs on Yearly's own pages: hands the extension the calendars and filters chosen there, which only that site can read */
const copyCalendars = () => {
  // Reloading the extension cuts off the pages that were already open
  if (!chrome.runtime?.id) return;
  const { calendars } = JSON.parse(localStorage.getItem('settings') ?? '{}');
  // None once logged out of Yearly: the last choice stays
  if (calendars?.length) chrome.storage.local.set({ calendars });
};

copyCalendars();
// Leaving the page, or clicking the toolbar button, after changing something
addEventListener('blur', copyCalendars);
addEventListener('pagehide', copyCalendars);
