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
