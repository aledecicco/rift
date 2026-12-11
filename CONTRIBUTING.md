# Contributing

Rift is open source under [AGPL-3.0](LICENSE), and issues and pull requests are welcome.

- **Bugs.** Open an issue with what you did, what you expected and what happened. "Open log folder" in the app's footer leads to `rift.log`, which holds no player names; attach it.
- **Features.** Open an issue first. Every feature has to fit Riot's [developer policies](https://developer.riotgames.com/policies/general): nothing that reads game memory, identifies hidden players, estimates MMR, shows what a player could not see in game, or acts without a click. [PRODUCT.md](PRODUCT.md) says what Rift is for and how it speaks.
- **Code.** The README's Development section has the setup and the checks CI runs. A change to behaviour or to the interface updates PRODUCT.md and DESIGN.md in the same pull request.
- **Security.** See [SECURITY.md](SECURITY.md).

Never commit a Riot API key, a recording of a real game, or another player's name.
