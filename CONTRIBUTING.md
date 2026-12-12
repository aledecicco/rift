# Contributing

## Introduction

First off, thank you for considering contributing to Crit.

Following these guidelines helps to communicate that you respect the time of the developers managing and developing this open source project. In return, they should reciprocate that respect in addressing your issue, assessing changes, and helping you finalize your pull requests.

Crit is an open source project and we love to receive contributions from our community. There are many ways to contribute, from improving the documentation, submitting bug reports and feature requests or writing code which can be incorporated into Crit itself.

Please don't use the issue tracker for questions about League of Legends itself or about your Riot account. [Riot's support](https://support-leagueoflegends.riotgames.com) is the place for those.

## Ground Rules

Responsibilities:

- Every change has to fit Riot's [developer policies](https://developer.riotgames.com/policies/general): nothing that reads game memory, identifies players the game hides, estimates MMR, shows what a player could not see in game, or acts in the League client without a click.
- Never commit a Riot API key, a recording of a real game, or another player's name.
- Create issues for any major changes and enhancements that you wish to make. Discuss things transparently and get community feedback.
- A change to behaviour or to the interface updates [PRODUCT.md](PRODUCT.md) and the design system in the same pull request: [DESIGN.md](DESIGN.md) holds its tokens and a map, and [.impeccable/design-full.md](.impeccable/design-full.md) the full text.
- Be welcoming to newcomers and encourage diverse new contributors from all backgrounds. See the [Code of Conduct](CODE_OF_CONDUCT.md).

## Your First Contribution

Working on your first Pull Request? You can learn how from this free series, [How to Contribute to an Open Source Project on GitHub](https://egghead.io/series/how-to-contribute-to-an-open-source-project-on-github).

At this point, you're ready to make your changes! Feel free to ask for help; everyone is a beginner at first.

## Getting started

For something that is bigger than a one or two line fix:

1. Create your own fork of the code.
2. Do the changes in your fork. The README's [Development](README.md#development) section has the setup.
3. Be sure the checks CI runs pass: formatting, lints, tests with coverage, and `scripts/check-policy.sh`.
4. Send a pull request.

Contributions are licensed under [AGPL-3.0](LICENSE), like the rest of Crit. There is no contributor licence agreement to sign.

Small contributions such as fixing spelling errors can be sent as a pull request without an issue first.

## How to report a bug

If you find a security vulnerability, do NOT open an issue. Follow [SECURITY.md](SECURITY.md) instead.

When filing an issue, make sure to answer these five questions:

1. What version of Crit are you using? The log's first line says it.
2. What version of Windows are you using?
3. What did you do?
4. What did you expect to see?
5. What did you see instead?

"Open log folder" in the app's footer leads to `crit.log`, which holds no player names. Attach it.

## How to suggest a feature or enhancement

Crit's philosophy is in [PRODUCT.md](PRODUCT.md): plain and true numbers, quiet in the moment, the player decides, and inside Riot's rules.

If you find yourself wishing for a feature that doesn't exist in Crit, you are probably not alone. Open an issue on our issues list on GitHub which describes the feature you would like to see, why you need it, and how it should work.

## Code review process

Every change lands through a pull request, and the `frontend`, `rust`, `build` and `e2e` checks must pass before it merges. After feedback has been given we expect responses within two weeks. After two weeks we may close the pull request if it isn't showing any activity.

This guide follows the [contributing template](https://github.com/nayafia/contributing-template) by Nadia Eghbal, with wording from the projects it cites.
