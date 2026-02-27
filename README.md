# Question Timer Chrome Extension

Track time spent on each question with keyboard shortcuts, pause/resume from the popup UI, and export a PDF summary.

## Features

- Start a new question timer with a shortcut (`Ctrl/Command + Shift + 1`)
- Stop the current question (`Ctrl/Command + Shift + 2`)
- Reset the current or most recent question (`Ctrl/Command + Shift + 3`)
- Pause/resume from the popup UI
- See per-question timings and total session time
- Rename questions in the list
- Export a PDF report

## Load in Chrome

1. Open `chrome://extensions`
2. Turn on **Developer mode**
3. Click **Load unpacked**
4. Select `/Users/shauryajain/Question Timer`

## Chrome Web Store Upload

- Privacy policy file in this project: `privacy-policy.html` (web page) and `PRIVACY_POLICY.md` (markdown copy).
- For the Chrome Web Store **Privacy Policy URL** field, host `privacy-policy.html` on any public URL (for example, GitHub Pages) and paste that public link.
- Privacy declaration for the listing:
  - Data is stored only in `chrome.storage.local` on the user's device.
  - No personal data is collected, sold, or shared.
  - No analytics, ads, or external network requests are used by the extension.

## Notes

- You can customize the keyboard shortcuts in `chrome://extensions/shortcuts`
- The timer state is stored in `chrome.storage.local`, so it persists across popup closes/browser restarts
