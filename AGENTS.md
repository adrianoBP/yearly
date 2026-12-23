# Working on Yearly

Guide for AI agents (and people) changing this repository. What the app does and how to run it: [README.md](README.md).
The server: [server/README.md](server/README.md).

## Use what the app already has

The same thing must look and work the same everywhere. Before adding any control, find it here and use it. If it isn't
here, search `src/styles.css` and `src/app/shared` first, and copy how the nearest existing screen does it.

| You need | Use | Not |
|---|---|---|
| Choose one value from a list | A plain `<select>`. `src/styles.css` (DROPDOWNS) styles the field, arrow and open list | Colours, arrows or lists of its own in a component's CSS, or a custom dropdown |
| A list of actions, or a choice opened from a button | `class="menu"` on a `popover` (MENUS in `src/styles.css`), as in the header's More menu | A `<select>` for actions |
| A date, or a range of days | `<app-date-picker>` | `<input type="date">` |
| A time | `<app-time-picker>` | `<input type="time">` |
| On or off | `<input type="checkbox" class="switch">` | A bare checkbox |
| A button | `btn`, with `btn-primary` for the one main action and `btn-ghost` for a quiet one; `icon-btn` for an icon alone | New button styles |
| An icon | `<svg [appIcon]="…">` with a Lucide icon | Emoji, image files or another icon set |
| Something loading | `<svg class="spinning" [appIcon]="loadingIcon" />` with Lucide's `LoaderCircle`, beside words that say what | A new spinner |
| A side panel or window | `WindowsService`, with `sheet-header`, `sheet-body` and `sheet-footer` | A new dialog |
| A colour, corner, shadow or bounce | The variables at the top of `src/styles.css` | Fixed values |

A component's CSS may set where a shared control sits and its size (panels use fields `2.1rem` high), nothing else about
its look. To change the look, change `src/styles.css`, so that it changes everywhere.

- Set `background-color`, not `background`, on a `<select>`: the arrow is a background image in some browsers.
- Every icon-only button needs an `aria-label`, and every field a label.
- Animations are short, show what changed, and respect `prefers-reduced-motion`. Ask before adding a hover animation to a
  new icon.
- Keep the header uncluttered: new actions go in the More menu.

## Rules

- Use only free services, and no paid tiers.
- What leaves the browser must match `public/privacy-policy.html` and the README's Privacy section. Change them together.
- Look places up through `WeatherService.geocode` only: it keeps to OpenStreetMap's limit.
- Never change the version by hand: the deploy sets it from the commits' gitmoji.
- Pushing to `main` deploys the app and the server. Don't commit or push unless asked.

## Check your work

```sh
npx ng test --watch=false
node --test server/yearly-server.test.mjs
npx ng build
```

Then look at the change in the browser, at desktop and phone width. `mockData` in `src/app/app.config.ts` gives a sample
year without signing in; set it back to `false` afterwards.
