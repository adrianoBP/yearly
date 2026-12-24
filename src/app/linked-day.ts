import moment from 'moment';

const KEY = 'yearly.linkedDay';

/**
 * A link such as /#day=2027-01-20 (the Chrome extension's) opens Yearly on that day. Read before the first page is
 * picked, which drops it from the address, and kept in this tab, as signing in leaves the page
 */
export function keepLinkedDay() {
  const day = new URLSearchParams(location.hash.slice(1)).get('day');
  if (day == null) return;
  sessionStorage.setItem(KEY, day);
  history.replaceState(null, '', location.pathname);
}

/** Takes it out, so it opens once; null when there's none, or it isn't a real date */
export function takeLinkedDay(): Date | null {
  const day = moment(sessionStorage.getItem(KEY), 'YYYY-MM-DD', true);
  sessionStorage.removeItem(KEY);
  return day.isValid() ? day.toDate() : null;
}
