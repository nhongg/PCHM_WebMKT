# Social Video Insights

A local dashboard that collects Facebook Page, Instagram professional-account, and TikTok video metrics and viewer comments, saves the latest snapshot to Google Sheets, and asks Gemini for content ideas. Gemini receives video metrics and descriptions, **not viewer comment text**. Only use data you are authorized to collect and share, and follow each platform's terms and your privacy obligations.

## What you need

- Node.js 20 or newer. This app has no package installation step.
- A Meta developer app with the approved permissions needed for a Facebook **Page** and an Instagram **professional account connected to a Page**. Personal Facebook profiles and personal Instagram accounts are not supported. The Page token needs Page feed, comments, and video insights access (`pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, and `read_insights`, as applicable). Instagram additionally needs `instagram_basic`, `instagram_manage_comments`, `instagram_manage_insights`, and `pages_read_engagement`. Your Meta app and token may need app review; test the endpoints in [Graph API Explorer](https://developers.facebook.com/tools/explorer/). Use a suitably long-lived token and renew it when it expires.
- A TikTok developer app approved for `video.list`, with an authorized user's **refresh token**. Use TikTok's [Login Kit authorization flow](https://developers.tiktok.com/doc/login-kit-web/) to obtain the initial token and its app's client key and secret. Separately, an approved TikTok **Research API** project and its research client key and secret are needed to read comments. Approval for Research API does not automatically grant `video.list`, or vice versa.
- A Google Cloud project with the Sheets API enabled, and a service account JSON key. Create a spreadsheet and share it with the service account's `client_email` as an editor. The spreadsheet ID is the part between `/d/` and `/edit` in its URL. Keep the key file private and preferably outside this folder.
- A [Gemini API key](https://aistudio.google.com/apikey) and access to the configured model. API usage may incur charges.

## Setup

1. Copy `config.example.json` to `config.json`.
2. Fill in the IDs, access tokens, TikTok credentials, Google spreadsheet ID, absolute path to the service account JSON key, and Gemini API key. For Windows paths in JSON use double backslashes, e.g. `C:\\Users\\you\\private\\service-account.json`. `scheduleTime` is your computer's local time in 24-hour format.
3. In a terminal opened in this folder, run `npm.cmd start` on Windows (or `npm start` elsewhere). Open **http://localhost:3210**.
4. Click **Sync now** for your first run. Errors appear on the dashboard and in the terminal. The spreadsheet will have three app-managed tabs: `Videos`, `Comments`, and `Analysis`. Their cell values are replaced on each successful export; do not use these tabs for manual data. Other tabs are untouched.

Keep the terminal running and your computer awake for scheduled daily syncs. If the app starts after the scheduled time, it will sync shortly after startup unless a sync already succeeded that day. Failed scheduled runs retry after an hour. Closing the terminal, sleeping, or shutting down the computer stops updates. The Sync now button works at any time.

## Running on macOS

After the project has been pushed to a Git repository, install Node.js 20 or newer on the Mac and run these commands in Terminal, replacing `<repository-url>` with your repository's URL:

```sh
git clone <repository-url>
cd MKT-BOT
cp config.example.json config.json
```

If the cloned folder has a different name, use that name in the `cd` command. Edit `config.json` with your own credentials and use the Mac's absolute path for `serviceAccountFile`, for example `/Users/you/private/service-account.json`. Then run `npm start` and open http://localhost:3210. Run `npm test` to check the mock API tests.

`config.json` and `data/` are excluded from Git, so configure them separately on the Mac and transfer any needed secrets securely. Do not run scheduled syncs on both computers with the same TikTok authorization: its refresh token rotates, so the other copy can become invalid.

## Data and limitations

- The app stores the latest successful snapshot and TikTok's rotating refresh token in `data/`. The configuration and data folders contain secrets or viewer content: do not share, publish, or commit them. Secure access to the computer and the Google Sheet. A local app is not a multi-user authentication system.
- All three platform connections, Gemini, and Sheets must succeed for a new snapshot. A failed run displays the error and keeps the previous dashboard snapshot. Google Sheets updates the three existing app-managed tabs in one batch; creating missing tabs is a separate step.
- Facebook data is discovered through video attachments in the Page feed, so videos not represented there may not appear. Facebook views are `total_video_views` (at least three seconds); Instagram uses `views`; TikTok uses `view_count`. These definitions are different and totals are not directly comparable. Meta insight availability and permissions can vary. Missing views are shown as unavailable, not zero.
- Viewer comments are collected from the APIs' top-level comment lists; replies are not collected. Some comments may be unavailable because of permissions, privacy rules, or API limits. Comment counts from the platforms may differ from the number of collected comments. Facebook's platform comment count is not requested and appears unavailable.
- TikTok's user refresh token is rotated and saved locally. If TikTok authorization expires or is revoked, obtain a new refresh token, update `config.json`, and remove only `data/tiktok-token.json` so the new token is used. Do not delete it during a sync.
- Only metrics and descriptions are sent to Gemini. They are third-party data; review your permissions and Google API terms before use. Gemini's analysis may be inaccurate and cannot see the actual video or audience comments.
- Large accounts can take time and use API quota. If any API rejects a request, correct its permissions, configuration, or quota and try again. No platform credentials are entered through the web page.

## Tests

Run `npm.cmd test` on Windows or `npm test` elsewhere. Tests use mock APIs; a real first sync requires your own approved credentials.
