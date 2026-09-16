# Question Timer

Question Timer is a Chrome extension for making study time measurable without making the study workflow heavier.

Start a timer for each question, pause when needed, rename entries after the session, and export a PDF summary that shows where the time went.

## Features

- Start the next question with `Ctrl/Command + Shift + 1`.
- Stop the current question with `Ctrl/Command + Shift + 2`.
- Reset the current or most recent question with `Ctrl/Command + Shift + 3`.
- Pause and resume from the popup.
- Review per-question timings and total session time.
- Rename questions in the session list.
- Export a PDF report.

## Privacy

The extension stores timer state in `chrome.storage.local`. It does not collect, sell, or share personal data, and it uses no analytics, ads, or external network requests. The project includes a [privacy policy](PRIVACY_POLICY.md) and the browser-facing [HTML version](privacy-policy.html).

## Load it locally

1. Open `chrome://extensions` in Chrome.
2. Enable **Developer mode**.
3. Select **Load unpacked**.
4. Choose this repository's root directory.

You can customize the keyboard shortcuts later from `chrome://extensions/shortcuts`.
