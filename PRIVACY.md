# Privacy policy

*Last updated: December 11, 2026. Draft: the owner reads and approves this before it is published.*

The privacy of your data, and it is your data, not ours, is a big deal to us. In this policy, we lay out: what data we collect and why; how your data is handled; and your rights with respect to your data. We promise we never sell your data: never have, never will.

This policy applies to Crit, a free, open-source companion app for League of Legends, to its website and to the Crit server. When we say "we", "our" or "us", we mean the maintainers of Crit. The source code is public at [github.com/aledecicco/crit](https://github.com/aledecicco/crit), so everything on this page can be checked against it.

## What we collect and why

Our guiding principle is to collect only what we need. Here's what that means in practice:

### Identity and access

Crit has no account of its own, and you need none to use it. Crit reads which League account is signed in to the League client on your computer, so that it can show your own games. That stays on your computer.

Sign in with Riot is not open yet. When it opens, signing in will be optional, and the Crit server will keep your Riot account identifier (PUUID), your Riot ID and a hash of Crit's own session token. Riot's tokens are used once to read which account signed in and are then discarded. Signing out deletes the session.

We'll never sell your personal information to third parties, and we won't use your name in marketing statements without your permission either.

### Billing information

Crit is free. We ask for no payment information and hold none.

### Product interactions

Crit reads the League client and the game through the local interfaces Riot provides. It never reads game memory. What it records stays on your computer, in Crit's own data folder (`%APPDATA%\io.github.aledecicco.crit` on Windows):

| File | What it holds |
|---|---|
| `games.json` | Your recorded games: your own numbers minute by minute, each death, your build, and the scoreboard the game showed every player at the end, with Riot IDs as the game showed them |
| `goals.json` | Your focus goal and how each game went against it |
| `groups.json` | The players who were on your team in three or more of your games, and the names you gave those groups |
| `settings.json`, `player.json`, `account.json` | Your settings, which League account each of them belongs to, and your sign-in to Crit once that exists |
| `crit.log` | A diagnostic log for bug reports. It holds no player names and nothing the game showed, and never grows past two files of 1 MB |

Each League account that plays on the computer has its own games, goals, groups and settings. None of these files is sent anywhere.

When Crit is connected to the Crit server, it sends the server only what a request needs: the rank and role you filter champion stats by; the Riot ID you search for, or the Riot IDs of the players the loading screen shows, to get their rank and match history; and your own account's identifier, to get Riot's record of your own games. The server is what calls Riot's API, since Riot's API key may never be inside an app.

The Crit server stores ranked matches it reads from Riot's API, to count win rates, builds and pace: for each match, the champions, roles, results, builds and timings. It keeps a list of the account identifiers it has read matches from, so that it does not read them twice, and keeps no names with them. Profiles and match histories you look up are held in memory for two minutes and are not written to disk.

Two more features are not open yet. When they open, the server will also store, for a ranked game you choose to put on the boards, the match, your account identifier, your champion and the number on the board; and, for a group you name while signed in, the name and its members' account identifiers, visible only to those members. This page will be updated before they open.

### General Geolocation data

The Crit server writes no log of requests and stores no IP addresses. The company that hosts it may keep standard connection logs, which include IP addresses, for a short time.

### Website interactions

Crit's website has no analytics, sets no cookies and loads nothing from third parties. It is hosted on GitHub Pages, and GitHub may log your IP address when you visit, as described in [GitHub's privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).

The app itself has no analytics, no telemetry and no crash reporting. It downloads champion, item and rune data and images from Riot's Data Dragon (`ddragon.leagueoflegends.com`), ability clips from Riot's CDN (`lol.dyn.riotcdn.net`) and ability data from CommunityDragon (`raw.communitydragon.org`), and asks GitHub whether a new version of Crit exists. Those requests carry nothing about you beyond what any download does, such as your IP address.

### Voluntary correspondence

When you email us with a question or to ask for help, or open an issue on GitHub, we keep that correspondence, including your email address, so that we have a history of past correspondence to reference if you reach out in the future.

### Other players

Crit shows information about other players only as the game or Riot's public API shows it: the scoreboard of a game you played, and the rank and match history of a Riot ID. It never looks up a player the game hides, such as your teammates in ranked champion select, estimates no hidden rating, and never shows custom games.

## When we access or disclose your information

**To provide products or services you've requested.** We use a hosting provider to run the Crit server, and GitHub to host the website, the source code and Crit's updates. We do not share your information with anyone else.

**To help you troubleshoot or squash a software bug, with your permission.** Crit's diagnostic log stays on your computer. We see it only if you choose to send it to us.

**Aggregated and de-identified data.** The champion win rates, builds and pace Crit shows are counted from ranked matches and name no player.

**When required under applicable law.** Our policy is to not respond to government requests for user data unless we are compelled by legal process. It is our policy to notify affected users before we disclose data unless we are legally prohibited from doing so.

## Your rights with respect to your information

We strive to apply the same data rights to everyone, regardless of their location. Some of these rights include:

- **Right to Know.** You have the right to know what personal information is collected, used, shared or sold. We outline both the categories and specific bits of data we collect, as well as how they are used, in this privacy policy.
- **Right of Access.** This includes your right to access the personal information we gather about you, and your right to obtain information about the sharing, storage, security and processing of that information.
- **Right to Correction.** You have the right to request correction of your personal information.
- **Right to Erasure / "To Be Forgotten".** This is your right to request, subject to certain limitations under applicable law, that your personal information be erased from our possession and, by extension, from all of our service providers.
- **Right to Complain.** You have the right to make a complaint regarding our handling of your personal information with the appropriate supervisory authority.
- **Right to Restrict Processing.** This is your right to request restriction of how and why your personal information is used or processed, including opting out of sale of your personal information. (Again: we never have and never will sell your personal data.)
- **Right to Object.** You have the right, in certain situations, to object to how or why your personal information is processed.
- **Right to Portability.** You have the right to receive the personal information we have about you and the right to transmit it to another party. What Crit records about your games is already yours, in readable files on your computer.
- **Right to not Be Subject to Automated Decision-Making.** You have the right to object to and prevent any decision that could have a legal or similarly significant effect on you from being made solely based on automated processes. Crit makes no such decisions.
- **Right to Non-Discrimination.** Crit is free for everyone, and exercising your data privacy rights changes nothing about how you can use it.

Everything on your computer is yours to read and delete: deleting Crit's data folder removes it all. For what the Crit server holds, in some cases we need to take reasonable steps to verify your identity before responding to a request. If you have questions about exercising these rights or need assistance, please contact us at [contact email].

You also have the right to lodge a complaint with a supervisory authority. If you are in the EU or UK, you can contact your data protection authority to file a complaint or learn more about local privacy laws.

Riot's own handling of your data is covered by [Riot's privacy notice](https://www.riotgames.com/en/privacy-notice).

## How we secure your data

All data is encrypted via [SSL/TLS](https://en.wikipedia.org/wiki/Transport_Layer_Security) when transmitted between the Crit server and the app. Riot's API key is held only on the server and never inside the app. For more information about how we keep Crit secure, please review our [security policy](SECURITY.md).

## Data retention

We keep your information for the time necessary for the purposes for which it is processed. Matches counted for champion stats are kept while their patch is shown. A sign-in session is kept until you sign out. A game you put on the boards and a group name are kept until you ask us to remove them. Through this policy, we have provided specific retention periods for certain types of information.

## Location of site and data

[Where the Crit server is hosted, once it is.] If you are located elsewhere, please be aware that any information you provide to the Crit server will be transferred to and stored there.

## Changes and questions

We may update this policy as needed to comply with relevant regulations and reflect any new practices. You can view a history of the changes to our policies [on GitHub](https://github.com/aledecicco/crit/commits/main/PRIVACY.md). Whenever we make a significant change to our policies, we will refresh the date at the top of this page.

Have any questions, comments, or concerns about this privacy policy, your data, or your rights with respect to your information? Please get in touch by emailing us at [contact email] and we'll be happy to try to answer them!

Adapted from the [Basecamp open-source policies](https://github.com/basecamp/policies) / [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

Crit isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
