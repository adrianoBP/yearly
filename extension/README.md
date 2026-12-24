# Yearly: Add & Countdown, a Chrome extension

One toolbar button for the events in your Google Calendar. Not published yet.

- **Add:** select text such as "dinner Friday 8pm at Rosie's" on any page, right-click → **Add “…” to Yearly**, check the
  event and save it to your main calendar. Or type it after clicking the button.
- **Countdown:** pin events, and the button shows the time left until the soonest, such as "16d".

Click a date under **Coming up** to open that day in Yearly, through a link such as `/#day=2027-01-20`.

**Calendars:** it shows the calendars and filters chosen in Yearly's settings, copied whenever Yearly is open in the same
Chrome ([yearly-site.ts](yearly-site.ts)). Until then, it uses the calendars ticked in Google Calendar.

It reuses the app's own code and styles. Chrome keeps and renews the Google sign-in itself, so the Yearly server isn't
used. That works in Google Chrome only: Edge and Brave don't have Chrome's Google sign-in.

## Try it

```sh
npm run extension
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick `dist/extension`.
After building again, press ↻ on its card.

Google only lets it sign in under the extension ID its client was made for. An unpacked extension's ID comes from its
folder's path, so from another folder or computer:

1. Copy the **ID** from `chrome://extensions`.
2. In the Google Cloud project, open **Google Auth Platform → Clients → Create client**, choose **Chrome Extension**, and
   paste the ID as the **Item ID**.
3. Put the new client's ID in [manifest.json](manifest.json) (it isn't a secret), build again and press ↻.

Without `oauth2` in the manifest, it runs on the app's sample year and saves nothing.

## Before publishing

- The store gives the extension a new ID, which needs its own client (or put the store's `key` in the manifest first).
- Cover the extension in `public/privacy-policy.html` and the main README's Privacy section, and in the store's privacy form.
- Check whether Google wants to verify the project again for the new client.
