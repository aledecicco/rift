# Security

## Reporting a problem

Report a vulnerability privately through GitHub: on the repository's **Security** tab, choose **Report a vulnerability**. Please do not open a public issue for it. You will get an answer within a week.

Worth reporting: anything that lets Rift act in the League client without a click, read or send data this repository's [privacy policy](PRIVACY.md) says it does not, run code from an update that was not signed, or expose the server's Riot API key.

## How Rift is built to be safe

- **No game memory, no injection.** The workspace forbids `unsafe` Rust, and the overlay is separate windows.
- **The Riot API key is never in the app.** `scripts/check-policy.sh` runs in CI and fails any desktop build that holds a key or calls Riot's web API.
- **Signed updates.** The app installs only updates signed with Rift's updater key.
- **Every change goes through a pull request** with tests, lints and an end-to-end run on Windows.

Only the latest release is supported.
