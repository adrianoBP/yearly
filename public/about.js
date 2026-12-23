// Previous and Next for the how-to cards in about.html. Without this file the page is the same, minus the buttons.
const nav = document.querySelector('.steps-nav');
const list = document.querySelector('.steps');
const cards = [...list.children];
const [previous, next] = nav.querySelectorAll('button');
const count = nav.querySelector('span');

/** Where the page has to be scrolled for a card to sit in place. Added up, as a stuck card reports where it's stuck */
const target = (index) => {
  const gap = parseFloat(getComputedStyle(list).rowGap);
  const above = cards.slice(0, index).reduce((sum, card) => sum + card.offsetHeight + gap, 0);
  const style = getComputedStyle(cards[index]);
  const top = style.position === 'sticky' ? parseFloat(style.top) : parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  return list.getBoundingClientRect().top + scrollY + above - top;
};

/** The card a click is scrolling to, so quick clicks count from there and not from wherever the page is by then */
let goal = null;
let stopped;

const update = () => {
  // The next card counts once it covers half the way
  const index = goal ?? Math.max(0, cards.findLastIndex((_, i) => target(i) <= scrollY + innerHeight * 0.4));
  count.textContent = `${index + 1} of ${cards.length}`;
  // Not disabled: that would drop the keyboard's place when the last card is reached
  previous.setAttribute('aria-disabled', index === 0);
  next.setAttribute('aria-disabled', index === cards.length - 1);
  return index;
};

const move = (step) => {
  const current = update();
  // Coming from above, the first card can still be half off the screen: Next shows all of it before moving on
  const unseen = step > 0 && goal === null && current === 0 && cards[0].getBoundingClientRect().bottom > innerHeight;
  const index = unseen ? 0 : current + step;
  if (!cards[index]) return;
  goal = index;
  update();
  scrollTo({ top: target(index) }); // smooth or not: scroll-behavior in the page's CSS
};

previous.addEventListener('click', () => move(-1));
next.addEventListener('click', () => move(1));
addEventListener('resize', update);
addEventListener('scroll', () => {
  update();
  clearTimeout(stopped);
  stopped = setTimeout(() => { goal = null; update(); }, 150);
}, { passive: true });
update();
nav.hidden = false;

// Step 2: a sample of this year to hover over, zoomed in on this month. Without it, a picture of December is there.
{
  const stage = document.getElementById('read-year');
  const now = new Date();
  const [year, month, today] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const at = (m, d) => new Date(year, m, d).getTime();
  const [personal, work, family] = ['var(--personal)', 'var(--work)', 'var(--family)'];

  // This month's events go around today: a five-day trip ahead, or behind when the month is nearly over
  const trip = today + 7 <= new Date(year, month + 1, 0).getDate() ? today + 3 : today - 7;
  const other = trip > today ? today - 4 : today - 13;
  // [first day, last day, title, time, colour]
  const thisMonth = [
    [trip, trip + 4, 'Rome', 'All day', personal],
    [trip, trip, 'Flight FR 1234 to Rome', '08:10', personal],
    [today, today, 'Design review', '10:00', work],
    [today, today, 'Lunch with Sam', '12:30', personal],
    [today, today, 'School concert', '18:30', family],
    [today + 1, today + 1, 'Dentist', '09:00', personal],
    [other, other + 2, 'Team offsite', 'All day', work],
    [trip + 9, trip + 9, "Mum's birthday", 'All day', family],
    [trip - 14, trip - 14, "Dinner at Rosie's", '19:30', personal],
  ].map(([from, to, ...event]) => [at(month, from), at(month, to), ...event]);
  const start = at(month, 1);
  const end = at(month + 1, 0);
  const events = [
    ...thisMonth.filter(([from, to]) => from >= start && to <= end),
    // The other months, as in the pictures
    ...[
      [0, 12, 0, 12, personal], [1, 7, 1, 14, personal], [2, 22, 2, 22, family], [2, 23, 2, 27, work], [3, 15, 3, 17, work],
      [4, 1, 4, 5, personal], [5, 13, 5, 13, personal], [5, 24, 5, 24, family], [6, 18, 7, 1, family], [7, 14, 7, 16, personal],
      [8, 21, 8, 25, work], [9, 17, 9, 25, family], [10, 10, 10, 13, work], [11, 20, 11, 28, personal],
    ].map(([m, d, m2, d2, colour]) => [at(m, d), at(m2, d2), '', '', colour]).filter(([from, to]) => to < start || from > end),
  ].map(([from, to, title, time, colour]) => ({ from, to, title, time, colour, lines: [] }));

  // Each event takes the first line that's free on all its days
  events.forEach((event, i) => {
    const taken = events.slice(0, i).filter((e) => e.from <= event.to && e.to >= event.from).map((e) => e.lane);
    event.lane = [0, 1, 2, 3].find((lane) => !taken.includes(lane));
  });

  const make = (tag, className, parent, text = '') => {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent?.append(element);
    return element;
  };
  const name = (date, options) => new Date(date).toLocaleDateString('en-GB', options);

  const live = make('div', 'live');
  const preview = make('div', 'preview');
  preview.setAttribute('role', 'status');

  /** Shows a day's events next to it, as the app does; today's while no day is pointed at */
  const show = (day, hovered) => {
    live.querySelector('.on')?.classList.remove('on');
    live.classList.toggle('focus', hovered);
    for (const event of events) for (const line of event.lines) line.classList.toggle('lit', day.events.includes(event));
    day.element.classList.add('on');
    preview.replaceChildren();
    make('b', '', preview, name(day.date, { weekday: 'long', day: 'numeric', month: 'long' }));
    for (const event of day.events) {
      const row = make('span', '', preview, event.title);
      row.style.setProperty('--c', event.colour);
      make('em', '', row, event.time);
    }
    // From the layout rather than what's on screen, as the year may still be zooming in. In %, so it keeps up with resizing
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = day.element;
    const [width, height] = [stage.clientWidth, stage.clientHeight];
    const left = offsetLeft + (x / 100) * width + offsetWidth / 2 - preview.offsetWidth / 2;
    const below = offsetTop + (y / 100) * width + offsetHeight + 4;
    const top = below + preview.offsetHeight > height - 4 ? below - offsetHeight - preview.offsetHeight - 8 : below;
    preview.style.left = `${(Math.max(6, Math.min(left, width - preview.offsetWidth - 6)) / width) * 100}%`;
    preview.style.top = `${(top / height) * 100}%`;
  };

  let current;
  for (let m = 0; m < 12; m++) {
    const box = make('div', m === month ? 'month current' : 'month', live);
    if (m !== month) box.setAttribute('aria-hidden', 'true');
    make('b', '', box, name(at(m, 1), { month: 'long' }));
    const days = make('div', 'days', box);
    for (const letter of 'MTWTFSS') make('i', '', days, letter).setAttribute('aria-hidden', 'true');
    for (let d = 1; d <= new Date(year, m + 1, 0).getDate(); d++) {
      const date = at(m, d);
      const column = (new Date(date).getDay() + 6) % 7;
      const its = events.filter((e) => e.from <= date && e.to >= date);
      // Only days with something to show can be reached with the keyboard
      const element = make(m === month && its.length ? 'button' : 'div', 'day', days);
      element.classList.toggle('weekend', column > 4);
      element.classList.toggle('past', date < at(month, today));
      element.classList.toggle('today', date === at(month, today));
      if (d === 1) element.style.gridColumnStart = column + 1;
      const num = make('span', 'num', element, d);
      if (its.some((e) => /flight/i.test(e.title)))
        // The app's plane (day.component.ts)
        num.insertAdjacentHTML('beforeend', '<svg class="plane" viewBox="0 0 24 24" aria-hidden="true"><path transform="rotate(45 12 12)" fill="currentColor" d="M12 2c.9 0 1.5 1.2 1.5 2.5V9l7.5 4.5V16l-7.5-2.2V18l2 1.5V21L12 20l-3.5 1v-1.5l2-1.5v-4.2L3 16v-2.5L10.5 9V4.5C10.5 3.2 11.1 2 12 2z" /></svg>');
      for (const event of its) {
        const line = make('span', 'line', element);
        line.classList.toggle('start', event.from === date);
        line.classList.toggle('end', event.to === date);
        line.style.setProperty('--c', event.colour);
        line.style.setProperty('--lane', event.lane);
        event.lines.push(line);
      }
      if (element.tagName !== 'BUTTON') continue;
      element.type = 'button';
      element.style.setProperty('--hover', its[0].colour);
      element.setAttribute('aria-label', `${name(date, { day: 'numeric', month: 'long' })}, ${its.length} event${its.length > 1 ? 's' : ''}`);
      const day = { date, element, events: its };
      if (d === today) current = day;
      element.addEventListener('pointerenter', () => show(day, true));
      element.addEventListener('focus', () => show(day, true));
      element.addEventListener('click', () => show(day, true)); // Safari doesn't focus a tapped button
      element.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && show(current, false));
      element.addEventListener('blur', () => show(current, false));
    }
  }

  // Where this month sits in the 4 by 3 year (its cells are 80 by 66cqw), brought to the middle of the 100 by 75cqw picture
  const x = 10 - (month % 4) * 80;
  const y = 4.5 - Math.floor(month / 4) * 66;
  stage.style.setProperty('--x', `${x}cqw`);
  stage.style.setProperty('--y', `${y}cqw`);
  live.setAttribute('role', 'group');
  live.setAttribute('aria-label', `A sample ${name(start, { month: 'long' })}: each line under the days is an event`);
  stage.replaceChildren(live, preview);
  document.querySelector('.try').hidden = false;
  show(current, false);
}
