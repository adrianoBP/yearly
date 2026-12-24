# Yearly: Add & Countdown, a Chrome extension

One toolbar button for the events in your Google Calendar. Not published yet.

- **Add:** select text such as "dinner Friday 8pm at Rosie's" on any page, right-click → **Add “…” to Yearly**, check the
  event and save it to your main calendar. Or type it after clicking the button.
- **Countdown:** pin events, and the button shows the time left until the soonest, such as "16d".

Click a date under **Coming up** to open that day in Yearly, through a link such as `/#day=2027-01-20`.

It reuses the app's own code and styles. Chrome keeps and renews the Google sign-in itself, so the Yearly server isn't
used. That works in Google Chrome only: Edge and Brave don't have Chrome's Google sign-in.

## Try it

```sh
npm run extension
```

In Chrome, open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick `dist/extension`.
After building again, press ↻ on its card. It starts on the app's sample year, without Google.

## Use your own calendar

1. Load it as above, and copy its **ID** from `chrome://extensions`. It stays the same while the folder does.
2. In the app's Google Cloud project, open **Google Auth Platform → Clients → Create client**, choose **Chrome
   extension**, and paste the ID as the **Item ID**.
3. Add the client to [manifest.json](manifest.json) (its ID isn't a secret), build again and press ↻:

   ```json
   "oauth2": {
     "client_id": "<the client ID>",
     "scopes": ["https://www.googleapis.com/auth/calendar.readonly", "https://www.googleapis.com/auth/calendar.events"]
   }
   ```

## Before publishing

- The store gives the extension a new ID, which needs its own client (or put the store's `key` in the manifest first).
- Cover the extension in `public/privacy-policy.html` and the main README's Privacy section, and in the store's privacy form.
- Check whether Google wants to verify the project again for the new client.
