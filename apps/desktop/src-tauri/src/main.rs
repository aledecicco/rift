// No console window behind the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod account;
mod against;
mod bans;
mod builds;
mod clear;
mod client;
mod clips;
mod ddragon;
mod diag;
mod duel;
mod game;
mod game_cfg;
mod goals;
mod groups;
mod history;
mod hud;
mod live_view;
mod overlay;
mod patch_calls;
mod patch_notes;
mod player;
mod profiles;
mod renamed;
mod replays;
mod settings;
mod stats;
mod stories;
mod tab;
mod timelines;
mod updater;

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use builds::BuildView;
use crit_types::{ChampionId, GameClaim, Matchups, Patch, RankFilter, Region, RiotId, Role, StatsSnapshot};
use ddragon::{Catalog, ChampionDetail, GameData};
use futures_util::future::join_all;
use lcu::champ_select::ChampSelect;
use lcu::import::Rest;
use lcu::live::{LiveGame, LivePlayer};
use lcu::scoreboard::Teams;
use overlay::Overlay;
use serde::Serialize;
use stats::StatsSource;
use tauri::{Emitter, Manager};
use tokio::sync::{Mutex, OnceCell};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("network: {0}")]
    Http(#[from] reqwest::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("unexpected data: {0}")]
    Malformed(&'static str),
    #[error("update: {0}")]
    Updater(#[from] tauri_plugin_updater::Error),
    /// The Crit server said no, in words for the player.
    #[error("{0}")]
    Refused(String),
    #[error("sign in with Riot to duel")]
    NotSignedIn,
    #[error("duels need the Crit server, which this build is not connected to")]
    NoServer,
    #[error("no update to install; check for one first")]
    NoPendingUpdate,
    #[error("the League client is not running")]
    ClientNotRunning,
    #[error("{0}")]
    Import(#[from] lcu::import::Error),
    #[error("enter a Riot ID as Name#TAG")]
    InvalidRiotId,
    #[error("no player {0} in this region")]
    NoSuchPlayer(String),
    #[error("could not save: {0}")]
    Io(#[from] std::io::Error),
    #[error("Crit needs Riot's record of this game first. It arrives a few minutes after the game.")]
    NoTimeline,
    #[error("no kills in this game to make clips of")]
    NothingToClip,
    #[error("this game was recorded before Crit kept its kills")]
    NoKills,
    #[error("a game is still running")]
    InGame,
    #[error("could not turn on the game's replay API: {0}")]
    ReplayApi(std::io::Error),
    #[error("{0}")]
    Replay(#[from] lcu::replay::Error),
    #[error("{0}")]
    Film(#[from] lcu::director::Error),
    #[error("Sign in with Riot is not available yet")]
    NoSignIn,
    #[error("the sign-in was not finished in the browser in time")]
    SignInTimedOut,
    #[error("could not open the browser: {0}")]
    Browser(#[from] tauri_plugin_opener::Error),
}

impl Serialize for Error {
    fn serialize<S: serde::Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&self.to_string())
    }
}

#[derive(Debug)]
struct AppState {
    http: reqwest::Client,
    ddragon_url: String,
    catalog: OnceCell<Catalog>,
    game_data: OnceCell<GameData>,
    champions: Mutex<HashMap<String, ChampionDetail>>,
    /// Where the game's own character files are read from; `None` reads none.
    cdragon_url: Option<String>,
    /// Each champion's abilities as numbers, read once; `None` for one that could not be read.
    kits: Mutex<HashMap<String, Option<Arc<crit_model::Kit>>>>,
    stats: StatsSource,
    /// Where profiles come from: the Crit server, or the mock.
    profiles: StatsSource,
    /// Each patch's notes, fetched once.
    patch_notes: Mutex<HashMap<Patch, Arc<OnceCell<patch_notes::PatchNotes>>>>,
    /// The build the overlay follows, chosen once per game.
    overlay_build: Mutex<Option<OverlayPlan>>,
    /// How often each badge is earned this patch, asked once a session.
    badge_rarity: OnceCell<Vec<crit_types::BadgeRarity>>,
}

/// One of each ability and an attack, at level 5 and at level 6, before items and resists.
#[derive(Debug, Clone, PartialEq, Serialize)]
struct LevelSix {
    champion: ChampionId,
    combo: crit_model::Change,
}

/// The levels a lane is told at: each one to the ultimate, then the levels that max an ability.
const LANE_LEVELS: [u8; 8] = [1, 2, 3, 4, 5, 6, 9, 13];

/// One of each ability and an attack from both laners at one level, before items and resists.
#[derive(Debug, Clone, PartialEq, Serialize)]
struct LaneLevel {
    level: u8,
    yours: f64,
    theirs: f64,
}

/// What the overlay follows for one champion and role: its build, and pace when known.
type OverlayPlan = (String, Role, BuildView, Option<crit_types::Benchmark>);

#[derive(Debug, Serialize)]
struct StatsResponse {
    mocked: bool,
    snapshot: StatsSnapshot,
}

/// `CommunityDragon`'s copy of the game's files, unpacked, by patch.
const CDRAGON_URL: &str = "https://raw.communitydragon.org";

impl AppState {
    fn new(http: reqwest::Client, ddragon_url: String, stats: StatsSource) -> Self {
        Self {
            http,
            ddragon_url,
            catalog: OnceCell::new(),
            game_data: OnceCell::new(),
            champions: Mutex::default(),
            cdragon_url: None,
            kits: Mutex::default(),
            stats,
            profiles: StatsSource::Mock,
            patch_notes: Mutex::default(),
            overlay_build: Mutex::default(),
            badge_rarity: OnceCell::new(),
        }
    }

    async fn catalog(&self) -> Result<&Catalog, Error> {
        self.catalog.get_or_try_init(|| ddragon::fetch_catalog(&self.http, &self.ddragon_url)).await
    }

    async fn game_data(&self) -> Result<&GameData, Error> {
        let version = &self.catalog().await?.version;
        self.game_data.get_or_try_init(|| ddragon::fetch_game_data(&self.http, &self.ddragon_url, version)).await
    }

    async fn build(&self, slug: &str, role: Role, rank: RankFilter) -> Result<BuildView, Error> {
        let champion = self.champion(slug).await?;
        let patch = &self.catalog().await?.patch;
        let data = self.game_data().await?;
        let build = self.stats.build(&self.http, &champion, role, patch, rank, data).await?;
        builds::resolve(&build, data)
    }

    /// Writes the chosen build's rune page into the client, named after the champion and role.
    /// The name of the player's page it overwrote, when every slot was taken.
    async fn import_runes(
        &self,
        rest: &Rest,
        slug: &str,
        role: Role,
        rank: RankFilter,
        choice: usize,
    ) -> Result<Option<String>, Error> {
        let builds = self.build(slug, role, rank).await?;
        let build = builds.choice(choice)?;
        let title = format!("{} {}", self.champion(slug).await?.name, role_label(role));
        Ok(lcu::import::import_runes(rest, &title, &build.page).await?)
    }

    async fn import_spells(
        &self,
        rest: &Rest,
        slug: &str,
        role: Role,
        rank: RankFilter,
        choice: usize,
    ) -> Result<(), Error> {
        let builds = self.build(slug, role, rank).await?;
        let build = builds.choice(choice)?;
        let spells = [build.summoner_spells[0].id, build.summoner_spells[1].id];
        Ok(lcu::import::import_spells(rest, spells).await?)
    }

    /// Adds the chosen build's items to the shop as an item set for this champion, named after it and the role.
    async fn import_items(
        &self,
        rest: &Rest,
        slug: &str,
        role: Role,
        rank: RankFilter,
        choice: usize,
    ) -> Result<(), Error> {
        let builds = self.build(slug, role, rank).await?;
        let build = builds.choice(choice)?;
        let champion = self.champion(slug).await?;
        let title = format!("{} {}", champion.name, role_label(role));
        let block = |title: &str, items: &[ddragon::Item]| lcu::import::ItemBlock {
            title: title.to_owned(),
            items: items.iter().map(|i| i.id).collect(),
        };
        let blocks = [block("Starting items", &build.starting_items), block("Core build", &build.core_items)];
        Ok(lcu::import::import_item_set(rest, &title, champion.id.0, &blocks).await?)
    }

    /// What the overlay shows for a snapshot of the game, with what the game's record has `seen` of
    /// it. `None` outside Summoner's Rift's roles, such as ARAM, which has no builds.
    async fn overlay(&self, game: &LiveGame, seen: overlay::Seen) -> Result<Option<Overlay>, Error> {
        let Some(role) = game.position else { return Ok(None) };
        let mut cached = self.overlay_build.lock().await;
        if !cached.as_ref().is_some_and(|(slug, r, ..)| *slug == game.champion && *r == role) {
            let build = self.build(&game.champion, role, RankFilter::default()).await?;
            // Pace is extra: without a benchmark the overlay still shows the build.
            let benchmark = self.benchmark(&game.champion, role, RankFilter::default()).await.ok().flatten();
            *cached = Some((game.champion.clone(), role, build, benchmark));
        }
        let champion = self.champion(&game.champion).await?;
        let (name, free_ranks) = (&champion.name, champion.free_ranks());
        let catalog = self.catalog().await?;
        let store = &self.game_data().await?.items;
        let named = |slug: &str| {
            catalog.champions.iter().find(|c| c.slug == slug).map_or_else(|| slug.to_owned(), |c| c.name.clone())
        };
        Ok(cached.as_ref().map(|(_, _, build, benchmark)| {
            overlay::derive(game, &catalog.version, name, free_ranks, build, store, benchmark.as_ref())
                .seen(game, seen, store, named)
        }))
    }

    async fn benchmark(
        &self,
        slug: &str,
        role: Role,
        rank: RankFilter,
    ) -> Result<Option<crit_types::Benchmark>, Error> {
        let champion = self.champion(slug).await?;
        let patch = &self.catalog().await?.patch;
        self.stats.benchmark(&self.http, champion.id, role, patch, rank).await
    }

    async fn champion(&self, slug: &str) -> Result<ChampionDetail, Error> {
        if let Some(detail) = self.champions.lock().await.get(slug) {
            return Ok(detail.clone());
        }
        let catalog = self.catalog().await?;
        if !catalog.champions.iter().any(|c| c.slug == slug) {
            return Err(Error::Malformed("no such champion"));
        }
        let detail = ddragon::fetch_champion(&self.http, &self.ddragon_url, &catalog.version, slug).await?;
        self.champions.lock().await.insert(slug.to_owned(), detail.clone());
        Ok(detail)
    }

    /// The champion's abilities as numbers, for the patch the catalog is on: formulas from the
    /// game's character file as `CommunityDragon` unpacks it, damage types from Data Dragon's
    /// tooltips. Asked once a champion; `None` when either file cannot be read.
    async fn kit(&self, slug: &str) -> Option<Arc<crit_model::Kit>> {
        if let Some(kit) = self.kits.lock().await.get(slug) {
            return kit.clone();
        }
        let kit = self.fetch_kit(slug).await.map(Arc::new);
        self.kits.lock().await.insert(slug.to_owned(), kit.clone());
        kit
    }

    /// What each of `champions` gains the level its ultimate comes, worked out from its
    /// abilities; a champion whose abilities cannot be read, or whose ultimate deals no damage
    /// the model can work out, is left out.
    async fn level_six(&self, champions: &[ChampionId]) -> Result<Vec<LevelSix>, Error> {
        let catalog = self.catalog().await?;
        let mut found = Vec::new();
        for &id in champions {
            let Some(champion) = catalog.champions.iter().find(|c| c.id == id) else { continue };
            let Some(kit) = self.kit(&champion.slug).await else { continue };
            if let Some(combo) = crit_model::level_six(&kit, &champion.base) {
                found.push(LevelSix { champion: id, combo });
            }
        }
        Ok(found)
    }

    /// The player's champion against the lane opponent, level by level: one of each ability and
    /// an attack from each, before items and resists. `None` unless both champions' abilities
    /// can be read.
    async fn lane_levels(&self, mine: ChampionId, theirs: ChampionId) -> Result<Option<Vec<LaneLevel>>, Error> {
        let catalog = self.catalog().await?;
        let find = |id: ChampionId| catalog.champions.iter().find(|c| c.id == id);
        let (Some(mine), Some(theirs)) = (find(mine), find(theirs)) else { return Ok(None) };
        let (Some(my_kit), Some(their_kit)) = (self.kit(&mine.slug).await, self.kit(&theirs.slug).await) else {
            return Ok(None);
        };
        Ok(Some(
            LANE_LEVELS
                .into_iter()
                .map(|level| LaneLevel {
                    level,
                    yours: crit_model::combo_at(&my_kit, &mine.base, level),
                    theirs: crit_model::combo_at(&their_kit, &theirs.base, level),
                })
                .collect(),
        ))
    }

    async fn fetch_kit(&self, slug: &str) -> Option<crit_model::Kit> {
        let base = self.cdragon_url.as_ref()?;
        let spells = self.champion(slug).await.ok()?.spells;
        // Data Dragon writes cooldowns by rank as `9/8/7/6/5`, or `7` when every rank has the same.
        let cooldowns: Vec<Vec<f64>> =
            spells.iter().map(|s| s.cooldown.split('/').filter_map(|n| n.parse().ok()).collect()).collect();
        let tooltips: Vec<String> = spells.into_iter().map(|s| s.tooltip).collect();
        let patch = self.catalog().await.ok()?.patch.clone();
        let name = slug.to_lowercase();
        // The patch's own files; `latest` while `CommunityDragon` has not unpacked the patch yet.
        for folder in [patch.as_str(), "latest"] {
            let url = format!("{base}/{folder}/game/data/characters/{name}/{name}.bin.json");
            let Ok(response) = self.http.get(url).send().await.and_then(reqwest::Response::error_for_status) else {
                continue;
            };
            if let Ok(file) = response.json::<serde_json::Value>().await {
                return crit_model::Kit::read(&file, &tooltips).map(|kit| kit.with_cooldowns(&cooldowns));
            }
        }
        None
    }

    /// The skin whose art shows `skin` of the champion `slug`, as a chroma has no art of its own.
    /// `None` when Data Dragon cannot say, so no art that does not exist is asked for.
    async fn skin_art(&self, slug: Option<&str>, skin: Option<u16>) -> Option<u16> {
        let skin = skin?;
        Some(self.champion(slug?).await.ok()?.skins.art(skin))
    }

    /// Each player of the running game in the skin whose art shows theirs.
    async fn show_skins(&self, players: &mut [LivePlayer]) {
        let shown = join_all(players.iter().map(|p| self.skin_art(Some(&p.champion), p.skin))).await;
        for (player, skin) in players.iter_mut().zip(shown) {
            player.skin = skin;
        }
    }

    /// Each teammate in champion select in the skin whose art shows theirs.
    async fn show_select_skins(&self, select: &mut ChampSelect) {
        let catalog = self.catalog().await.ok();
        let slug = |id: Option<ChampionId>| Some(catalog?.champions.iter().find(|c| Some(c.id) == id)?.slug.as_str());
        let shown = join_all(select.allies.iter().map(|p| self.skin_art(slug(p.champion), p.skin))).await;
        for (player, skin) in select.allies.iter_mut().zip(shown) {
            player.skin = skin;
        }
    }

    /// A recorded game's teams for display, each player in the skin whose art shows theirs.
    async fn show_teams(&self, mut teams: Teams) -> Result<[profiles::TeamView; 2], Error> {
        let lines: Vec<_> = teams.iter_mut().flat_map(|t| &mut t.players).collect();
        let shown = join_all(lines.iter().map(|l| self.skin_art(Some(&l.champion), l.skin))).await;
        for (line, skin) in lines.into_iter().zip(shown) {
            line.skin = skin;
        }
        Ok(profiles::resolve_teams(teams, self.catalog().await?, self.game_data().await?))
    }

    /// Both teams of game `game_id` as the client's end-of-game screen shows them, once it does.
    /// `None` when the client never shows them, or names a champion the catalog lacks.
    async fn end_of_game(&self, rest: &Rest, game_id: u64, poll: Duration, wait: Duration) -> Option<Teams> {
        let stats = lcu::end_of_game::wait_for_stats(rest, game_id, poll, wait).await.ok()??;
        let catalog = self.catalog().await.ok()?;
        lcu::end_of_game::teams(&stats, |id| catalog.champions.iter().find(|c| c.id == id).map(|c| c.slug.clone()))
    }

    /// Both teams of game `game_id` from the client's match history, `me(puuid, champion)` picking
    /// out the player. `None` when the history does not have the game, as before it files it, or
    /// names a champion the catalog lacks.
    async fn history_teams(
        &self,
        rest: &Rest,
        game_id: u64,
        me: impl Fn(&str, &str) -> bool,
    ) -> Result<Option<Teams>, Error> {
        let Some(found) = lcu::match_history::game(rest, game_id).await? else { return Ok(None) };
        let catalog = self.catalog().await?;
        let slug = |id| catalog.champions.iter().find(|c| c.id == id).map(|c| c.slug.clone());
        Ok(lcu::match_history::teams(&found, slug, me))
    }

    /// The signed-in player's latest games from the client's match history, newest first, each
    /// resolved for display as a profile's games are. `None` before sign-in.
    async fn latest_games(&self, rest: &Rest) -> Result<Option<Vec<profiles::MatchView>>, Error> {
        let Some(me) = lcu::identity::me(rest).await? else { return Ok(None) };
        let list = lcu::match_history::latest(rest).await?;
        let data = self.game_data().await?;
        let games = lcu::match_history::summaries(&list, &me.puuid);
        Ok(Some(games.into_iter().map(|m| profiles::resolve_match(m, data)).collect()))
    }

    /// Both teams of one of the signed-in player's games from the client's match history, by its
    /// match-v5 id, their line marked. `None` when the history does not have the game.
    async fn own_history_teams(&self, rest: &Rest, match_id: &str) -> Result<Option<[profiles::TeamView; 2]>, Error> {
        let Some(game_id) = match_id.rsplit_once('_').and_then(|(_, id)| id.parse().ok()) else { return Ok(None) };
        let puuid = lcu::identity::me(rest).await?.map(|me| me.puuid);
        match self.history_teams(rest, game_id, |p, _| puuid.as_deref() == Some(p)).await? {
            Some(teams) => Ok(Some(self.show_teams(teams).await?)),
            None => Ok(None),
        }
    }

    async fn profile(&self, region: Region, riot_id: &str) -> Result<profiles::ProfileView, Error> {
        let id = RiotId::parse(riot_id).ok_or(Error::InvalidRiotId)?;
        let champions: Vec<ChampionId> = self.catalog().await?.champions.iter().map(|c| c.id).collect();
        let data = self.game_data().await?;
        let profile = self.profiles.profile(&self.http, region, &id, &champions, data).await?;
        let profile = profile.ok_or_else(|| Error::NoSuchPlayer(format!("{}#{}", id.game_name, id.tag_line)))?;
        Ok(profiles::resolve(profile, data, self.profiles.is_mock()))
    }

    /// What changed in `patch`, the catalog's when `None`.
    async fn patch_notes(&self, patch: Option<Patch>) -> Result<patch_notes::PatchNotes, Error> {
        let patch = match patch {
            Some(patch) => patch,
            None => self.catalog().await?.patch.clone(),
        };
        let notes = Arc::clone(self.patch_notes.lock().await.entry(patch.clone()).or_default());
        notes
            .get_or_try_init(|| async {
                let mut notes = patch_notes::fetch(&self.http, &self.ddragon_url, &patch).await?;
                // Ability damage is not in Data Dragon: the stats server reads it from the game's files.
                if let Ok(changes) = self.stats.ability_changes(&self.http, &notes.from, &notes.to).await
                    && let Ok(catalog) = self.catalog().await
                {
                    patch_notes::add_abilities(&mut notes, &changes, |id| {
                        catalog.champions.iter().find(|c| c.id == id).map(|c| (c.slug.clone(), c.name.clone()))
                    });
                }
                Ok::<_, Error>(notes)
            })
            .await
            .cloned()
    }

    /// Records against lane opponents for each of `champions` in `role`, for draft help.
    async fn matchups(&self, champions: &[ChampionId], role: Role, rank: RankFilter) -> Result<Vec<Matchups>, Error> {
        let catalog = self.catalog().await?;
        let ids: Vec<ChampionId> = catalog.champions.iter().map(|c| c.id).collect();
        let mut all = Vec::with_capacity(champions.len());
        for &champion in champions.iter().filter(|c| ids.contains(c)) {
            all.push(self.stats.matchups(&self.http, champion, role, &catalog.patch, rank, &ids).await?);
        }
        Ok(all)
    }

    /// How often each badge is earned in ranked games of the current patch, of every rank. Empty
    /// without the stats server.
    async fn badge_rarity(&self) -> Result<&[crit_types::BadgeRarity], Error> {
        let patch = &self.catalog().await?.patch;
        Ok(self.badge_rarity.get_or_try_init(|| self.stats.badge_rarity(&self.http, patch)).await?)
    }

    /// Crit's calls for `patch`, the catalog's when `None`: which way each changed champion's win
    /// rate goes, sized by how the changes of up to `patch_calls::HISTORY` earlier patches moved
    /// win rates, beside the win rate the patch's own games show. `None` without the stats
    /// server, whose made-up numbers would teach nothing.
    async fn patch_calls(&self, patch: Option<Patch>) -> Result<Option<patch_calls::PatchCalls>, Error> {
        if self.stats.is_mock() {
            return Ok(None);
        }
        let notes = self.patch_notes(patch).await?;
        let ids: Vec<ChampionId> = self.catalog().await?.champions.iter().map(|c| c.id).collect();
        let snapshot = |patch: Patch| {
            let ids = &ids;
            async move { self.stats.snapshot(&self.http, &patch, RankFilter::All, ids).await }
        };
        // Each earlier patch with its notes and the win rates on both sides of it.
        let mut learned = Vec::new();
        for earlier in notes.earlier.iter().take(patch_calls::HISTORY) {
            let Ok(old) = self.patch_notes(Some(earlier.clone())).await else { break };
            let (Ok(before), Ok(now)) = (snapshot(old.from.clone()).await, snapshot(old.to.clone()).await) else {
                break;
            };
            learned.push((old, before, now));
        }
        // How much each changed champion's abilities matter, from its kit as it stands now.
        let mut importance = patch_calls::Importance::new();
        let catalog = self.catalog().await?;
        for changed in learned.iter().map(|(old, ..)| old).chain([&notes]).flat_map(|n| &n.champions) {
            if importance.contains_key(&changed.id) {
                continue;
            }
            let Some(champion) = catalog.champions.iter().find(|c| c.id == changed.id) else { continue };
            if let Some(kit) = self.kit(&champion.slug).await {
                importance.insert(changed.id, crit_model::importance(&kit, &champion.base));
            }
        }
        let importance = &importance;
        let patches: Vec<Vec<patch_calls::Sample>> = learned
            .iter()
            .map(|(old, before, now)| {
                patch_calls::samples(old, &patch_calls::calls(old, before, now, None, importance), importance)
            })
            .collect();
        let without = |skip: Option<usize>| -> Vec<patch_calls::Sample> {
            patches.iter().enumerate().filter(|(i, _)| Some(*i) != skip).flat_map(|(_, p)| p.iter().copied()).collect()
        };
        // Calls carry a size only when sizes learned from some patches do better on the others
        // than calling no change at all.
        let miss = patch_calls::held_out(&patches);
        let sized = |samples: &[patch_calls::Sample]| miss.and_then(|_| patch_calls::fit(samples));
        // An earlier patch is judged by calls sized from the other patches, never from its own outcome.
        let record = learned
            .iter()
            .enumerate()
            .map(|(i, (old, before, now))| {
                let weights = sized(&without(Some(i)));
                patch_calls::record(&old.to, &patch_calls::calls(old, before, now, weights.as_ref(), importance))
            })
            .filter(|record| record.calls > 0)
            .collect();
        let weights = sized(&without(None));
        let (before, now) = (snapshot(notes.from.clone()).await?, snapshot(notes.to.clone()).await?);
        let mut champions = patch_calls::calls(&notes, &before, &now, weights.as_ref(), importance);
        // A server from before days were kept answers with an error: the calls stand without a track.
        if let Ok(days) = self.stats.days(&self.http, &notes.to).await {
            patch_calls::follow(&mut champions, &days);
        }
        Ok(Some(patch_calls::PatchCalls { from: notes.from, to: notes.to, champions, record, miss }))
    }

    async fn stats(&self, rank: RankFilter) -> Result<StatsResponse, Error> {
        let catalog = self.catalog().await?;
        let ids: Vec<ChampionId> = catalog.champions.iter().map(|c| c.id).collect();
        let snapshot = self.stats.snapshot(&self.http, &catalog.patch, rank, &ids).await?;
        Ok(StatsResponse { mocked: self.stats.is_mock(), snapshot })
    }
}

#[tauri::command]
async fn catalog(state: tauri::State<'_, AppState>) -> Result<Catalog, Error> {
    state.catalog().await.cloned()
}

#[tauri::command]
async fn champion(state: tauri::State<'_, AppState>, slug: String) -> Result<ChampionDetail, Error> {
    state.champion(&slug).await
}

#[tauri::command]
async fn stats(state: tauri::State<'_, AppState>, rank: RankFilter) -> Result<StatsResponse, Error> {
    state.stats(rank).await
}

#[tauri::command]
async fn build(
    state: tauri::State<'_, AppState>,
    slug: String,
    role: Role,
    rank: RankFilter,
) -> Result<BuildView, Error> {
    state.build(&slug, role, rank).await
}

/// Each account's focus goal and its past results, and the game being tracked.
#[derive(Debug)]
struct Goals {
    path: std::path::PathBuf,
    book: std::sync::Mutex<goals::GoalShelf>,
    tracker: std::sync::Mutex<goals::Tracker>,
}

impl Goals {
    fn open(path: std::path::PathBuf) -> Self {
        let book = goals::GoalShelf::load(&path);
        Self { path, book: std::sync::Mutex::new(book), tracker: std::sync::Mutex::default() }
    }

    /// A panic elsewhere never loses the player's goal.
    fn book(&self) -> std::sync::MutexGuard<'_, goals::GoalShelf> {
        self.book.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn tracker(&self) -> std::sync::MutexGuard<'_, goals::Tracker> {
        self.tracker.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// The goal and results of the account `owner`.
    fn summary(&self, owner: Option<&str>) -> goals::GoalSummary {
        goals::GoalSummary::from(self.book().of(owner))
    }

    /// Follows one snapshot of the running game, and says where `owner`'s goal stands.
    fn follow(&self, game: &LiveGame, owner: Option<&str>) -> Option<goals::Progress> {
        let goal = self.book().of(owner).goal?;
        let mut tracker = self.tracker();
        tracker.update(game);
        tracker.progress(goal)
    }

    /// Records the result of `owner`'s goal for the game that just ended, and starts afresh. The
    /// result, when the game counted for the goal.
    fn finish_game(&self, owner: Option<&str>) -> Option<goals::GoalResult> {
        let tracker = std::mem::take(&mut *self.tracker());
        let mut books = self.book();
        let result = books.of(owner).goal.and_then(|goal| tracker.finish(goal))?;
        books.of_mut(owner).record(result);
        if let Err(e) = books.save(&self.path) {
            eprintln!("could not save the goal's result: {e}");
        }
        Some(result)
    }

    fn set(&self, goal: Option<goals::Goal>, owner: Option<&str>) -> std::io::Result<goals::GoalSummary> {
        let mut books = self.book();
        books.of_mut(owner).goal = goal;
        books.save(&self.path)?;
        Ok(goals::GoalSummary::from(books.of(owner)))
    }
}

/// The player's own games, kept on this computer, and the game being recorded.
#[derive(Debug)]
struct GameLog {
    path: std::path::PathBuf,
    history: std::sync::Mutex<history::History>,
    tape: std::sync::Mutex<history::Tape>,
}

impl GameLog {
    fn open(path: std::path::PathBuf) -> Self {
        let history = history::History::load(&path);
        Self { path, history: std::sync::Mutex::new(history), tape: std::sync::Mutex::default() }
    }

    /// A panic elsewhere never loses the player's games.
    fn history(&self) -> std::sync::MutexGuard<'_, history::History> {
        self.history.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    /// Records the moment and answers what the overlay needs of the record: where the first clear
    /// stands against the fastest one and when its camps come back, the deaths so far, what the lane
    /// opponent just got, and the usual vision score by now, of the player `owner`.
    fn follow(&self, game: &LiveGame, owner: Option<&str>) -> overlay::Seen {
        let (clear, respawns, deaths, opponent_got, opponent_ultimate) = {
            let mut tape = self.tape.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            tape.update(game);
            let since = game.game_time - overlay::FINISHED_FOR;
            (
                tape.clear_on_overlay(),
                tape.respawns(),
                tape.deaths().to_vec(),
                tape.opponent_items_since(since),
                tape.opponent_ultimate_since(since),
            )
        };
        let history = self.history();
        overlay::Seen {
            clear: clear.map(|(camps, over)| history.split(owner, &game.champion, &camps, over)),
            respawns,
            deaths,
            opponent_got,
            opponent_ultimate,
            usual_vision: game.position.and_then(|role| history.usual_vision(owner, role, game.game_time)),
        }
    }

    /// Keeps the game that just ended, and starts a fresh tape.
    fn finish_game(&self, ended: history::Ended) -> std::io::Result<()> {
        let tape = std::mem::take(&mut *self.tape.lock().unwrap_or_else(std::sync::PoisonError::into_inner));
        let Some(game) = tape.finish(ended) else { return Ok(()) };
        let mut history = self.history();
        history.record(game);
        history.save(&self.path)
    }

    /// Keeps `teams` with the recorded game `game_id`. `false` when that game was not kept.
    fn keep_teams(&self, game_id: u64, teams: Teams) -> std::io::Result<bool> {
        let mut history = self.history();
        if !history.keep_teams(game_id, teams) {
            return Ok(false);
        }
        history.save(&self.path)?;
        Ok(true)
    }

    /// Fills in from the client's match history the scoreboard of each recorded game that wants
    /// one, newest first, skipping the games in `asked` and adding the ones it asks about. Saves
    /// what it filled, even when the client stops answering partway. Returns how many it filled.
    async fn fill_scoreboards(&self, state: &AppState, rest: &Rest, asked: &mut HashSet<u64>) -> Result<usize, Error> {
        let wanted: Vec<_> = self
            .history()
            .games
            .iter()
            .rev()
            .filter(|g| g.wants_scoreboard() && g.game_id.is_some_and(|id| !asked.contains(&id)))
            .cloned()
            .collect();
        let mut filled = 0;
        let mut outcome = Ok(());
        for game in &wanted {
            let Some(game_id) = game.game_id else { continue };
            match state.history_teams(rest, game_id, |puuid, champion| game.is_mine(puuid, champion)).await {
                Ok(teams) => {
                    asked.insert(game_id);
                    filled += usize::from(teams.is_some_and(|teams| self.history().fill_teams(game_id, teams)));
                }
                Err(e) => {
                    outcome = Err(e);
                    break;
                }
            }
        }
        if filled > 0 {
            self.history().save(&self.path)?;
        }
        outcome.map(|()| filled)
    }
}

/// How long the client may take to show a game's end, and how often it is asked.
const END_OF_GAME_WAIT: Duration = Duration::from_mins(3);
const END_OF_GAME_POLL: Duration = Duration::from_secs(1);
/// How long the client's match history may take to file a game that just ended, and how often it
/// is asked; how often Crit looks for the client to fill in older games' scoreboards.
const MATCH_HISTORY_WAIT: Duration = Duration::from_mins(10);
const MATCH_HISTORY_POLL: Duration = Duration::from_secs(30);

/// Keeps the client's end-of-game scoreboard with the game just recorded, once the client shows
/// it, in place of the live game's, which shows no gold, damage or spells. When the client never
/// shows it, the game's scoreboard comes from the client's match history once it files the game.
async fn keep_end_of_game(handle: tauri::AppHandle, game_id: u64) {
    let Ok(rest) = client_rest().await else { return };
    let state = handle.state::<AppState>();
    let log = handle.state::<GameLog>();
    let kept = if let Some(teams) = state.end_of_game(&rest, game_id, END_OF_GAME_POLL, END_OF_GAME_WAIT).await {
        tracing::info!("scoreboard: from the client's end-of-game screen");
        log.keep_teams(game_id, teams).map_err(Error::from)
    } else {
        tracing::info!("scoreboard: the end-of-game screen gave none; waiting for the match history");
        fill_scoreboard_soon(&log, &state, &rest, game_id, MATCH_HISTORY_POLL, MATCH_HISTORY_WAIT).await
    };
    match kept {
        Ok(true) => {
            let _ = handle.emit_to("main", "games", ());
        }
        Ok(false) => tracing::warn!("scoreboard: none kept for the game"),
        Err(e) => tracing::warn!("scoreboard: could not keep the game's: {e}"),
    }
}

/// Fills in game `game_id`'s scoreboard from the client's match history, asking every `poll`
/// until the history has filed the game or `wait` runs out. `false` when it never does.
async fn fill_scoreboard_soon(
    log: &GameLog,
    state: &AppState,
    rest: &Rest,
    game_id: u64,
    poll: Duration,
    wait: Duration,
) -> Result<bool, Error> {
    let deadline = tokio::time::Instant::now() + wait;
    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(poll).await;
        let mut others: HashSet<u64> =
            log.history().games.iter().filter_map(|g| g.game_id).filter(|&id| id != game_id).collect();
        if log.fill_scoreboards(state, rest, &mut others).await? > 0 {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Once the client runs, fills in from its match history the scoreboards of recorded games that
/// have none, or only the live game's: once a session, once the client has answered for each.
async fn backfill_scoreboards(handle: tauri::AppHandle) {
    let mut asked = HashSet::new();
    loop {
        if let Ok(rest) = client_rest().await {
            let filled =
                handle.state::<GameLog>().fill_scoreboards(&handle.state::<AppState>(), &rest, &mut asked).await;
            if filled.as_ref().is_ok_and(|&n| n > 0) {
                let _ = handle.emit_to("main", "games", ());
            }
            if filled.is_ok() {
                return;
            }
        }
        tokio::time::sleep(MATCH_HISTORY_POLL).await;
    }
}

/// Unix time in milliseconds.
fn now_millis() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .ok()
        .and_then(|d| i64::try_from(d.as_millis()).ok())
        .unwrap_or_default()
}

/// What the overlay shows for a moment of the game, or `None` once the game has ended, when the
/// game's goal result and record are kept.
async fn overlay_for(handle: &tauri::AppHandle, game: Option<LiveGame>) -> Option<Overlay> {
    let goals = handle.state::<Goals>();
    let log = handle.state::<GameLog>();
    let owner = handle.state::<player::Players>().puuid();
    let owner = owner.as_deref();
    if let Some(game) = game {
        let seen = log.follow(&game, owner);
        handle.state::<AppState>().overlay(&game, seen).await.ok().flatten().map(|mut o| {
            o.goal = goals.follow(&game, owner);
            o
        })
    } else {
        let goal = goals.finish_game(owner);
        let (game_id, player) = match client_rest().await {
            Ok(rest) => (
                lcu::replay::current_game_id(&rest).await.ok().flatten(),
                lcu::identity::me(&rest).await.ok().flatten(),
            ),
            Err(_) => (None, None),
        };
        let patch = handle.state::<AppState>().catalog().await.ok().map(|c| c.patch.as_str().to_owned());
        if let Err(e) = log.finish_game(history::Ended { at: now_millis(), game_id, patch, player, goal }) {
            eprintln!("could not save the game: {e}");
        }
        if let Some(game_id) = game_id {
            tauri::async_runtime::spawn(keep_end_of_game(handle.clone(), game_id));
        }
        let _ = handle.emit_to("main", "goals", goals.summary(owner));
        let _ = handle.emit_to("main", "games", ());
        None
    }
}

/// The player's recorded games with their match-v5 timelines, fetching some of the missing ones.
#[tauri::command]
async fn timelines(
    state: tauri::State<'_, AppState>,
    log: tauri::State<'_, GameLog>,
    store: tauri::State<'_, timelines::Store>,
    players: tauri::State<'_, player::Players>,
) -> Result<timelines::Timelines, Error> {
    if state.profiles.is_mock() {
        return Ok(timelines::Timelines { available: false, games: Vec::new(), missing: 0 });
    }
    let games: Vec<_> = log.history().of(players.puuid().as_deref()).cloned().collect();
    let (http, source) = (&state.http, &state.profiles);
    timelines::gather(&games, &store, |player, game_id| async move {
        source.timeline(http, player.region, game_id, &player.puuid).await
    })
    .await
}

/// Sends one of the player's games for the boards of the role they played.
#[tauri::command]
async fn submit_game(
    state: tauri::State<'_, AppState>,
    log: tauri::State<'_, GameLog>,
    accounts: tauri::State<'_, account::Accounts>,
    ended_at: i64,
) -> Result<stats::Submitted, Error> {
    let claim = {
        let history = log.history();
        let game = history.games.iter().find(|g| g.ended_at == ended_at).ok_or(Error::Malformed("no such game"))?;
        let (Some(game_id), Some(player)) = (game.game_id, game.player.as_ref()) else {
            return Err(Error::Malformed("this game was recorded before Crit kept who played it"));
        };
        GameClaim { region: player.region, game_id, puuid: player.puuid.clone() }
    };
    let token = accounts.token();
    state.profiles.submit_game(&state.http, &claim, token.as_deref()).await
}

/// Whose place the boards show without a Crit sign-in: the player the client last showed, or
/// else the player of the latest recorded game.
fn board_player(players: &player::Players, log: &GameLog) -> Option<String> {
    players
        .puuid()
        .or_else(|| log.history().games.iter().rev().find_map(|g| g.player.as_ref().map(|p| p.puuid.clone())))
}

/// The boards of one role, of every champion or one, with where the signed-in player stands, or
/// else the player the client last showed.
#[tauri::command]
async fn boards(
    state: tauri::State<'_, AppState>,
    log: tauri::State<'_, GameLog>,
    accounts: tauri::State<'_, account::Accounts>,
    players: tauri::State<'_, player::Players>,
    role: Role,
    champion: Option<ChampionId>,
) -> Result<Vec<crit_types::Board>, Error> {
    let puuid = board_player(&players, &log);
    let token = accounts.token();
    state.profiles.boards(&state.http, role, champion, puuid.as_deref(), token.as_deref()).await
}

/// Who earned each badge most often, on every champion or one, with where the signed-in player
/// stands, or else the player the client last showed.
#[tauri::command]
async fn badge_boards(
    state: tauri::State<'_, AppState>,
    log: tauri::State<'_, GameLog>,
    accounts: tauri::State<'_, account::Accounts>,
    players: tauri::State<'_, player::Players>,
    champion: Option<ChampionId>,
) -> Result<Vec<crit_types::BadgeBoard>, Error> {
    let puuid = board_player(&players, &log);
    let token = accounts.token();
    state.profiles.badge_boards(&state.http, champion, puuid.as_deref(), token.as_deref()).await
}

/// How often each badge is earned in ranked games this patch; empty without the stats server.
#[tauri::command]
async fn badge_rarity(state: tauri::State<'_, AppState>) -> Result<Vec<crit_types::BadgeRarity>, Error> {
    state.badge_rarity().await.map(<[_]>::to_vec)
}

/// The Riot account signed in to Crit, if any.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn account(accounts: tauri::State<'_, account::Accounts>) -> Option<crit_types::Account> {
    accounts.account()
}

/// Opens the folder that holds Crit's diagnostic log.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes the app handle by value")]
fn open_log_folder(app: tauri::AppHandle) -> Result<(), Error> {
    use tauri_plugin_opener::OpenerExt;
    let dir = app.path().app_log_dir().map_err(std::io::Error::other)?;
    app.opener().open_path(dir.to_string_lossy(), None::<&str>)?;
    Ok(())
}

/// How often the app asks whether the player finished signing in, and for how long.
const SIGN_IN_POLL: std::time::Duration = std::time::Duration::from_secs(2);
const SIGN_IN_WAIT: std::time::Duration = std::time::Duration::from_mins(10);

/// Opens Riot's sign-in page in the player's browser and waits for them to finish there.
#[tauri::command]
async fn sign_in(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    accounts: tauri::State<'_, account::Accounts>,
) -> Result<crit_types::Account, Error> {
    use tauri_plugin_opener::OpenerExt;
    let start = state.profiles.start_sign_in(&state.http).await?.ok_or(Error::NoSignIn)?;
    app.opener().open_url(&start.url, None::<&str>)?;
    let deadline = tokio::time::Instant::now() + SIGN_IN_WAIT;
    while tokio::time::Instant::now() < deadline {
        tokio::time::sleep(SIGN_IN_POLL).await;
        if let Some(session) = state.profiles.finish_sign_in(&state.http, &start.handle).await? {
            let account = session.account.clone();
            accounts.save(session)?;
            return Ok(account);
        }
    }
    Err(Error::SignInTimedOut)
}

/// Signs out here and on the server, which takes the player's name off the boards.
#[tauri::command]
async fn sign_out(
    state: tauri::State<'_, AppState>,
    accounts: tauri::State<'_, account::Accounts>,
) -> Result<(), Error> {
    if let Some(token) = accounts.token() {
        state.profiles.sign_out(&state.http, &token).await?;
    }
    accounts.clear()?;
    Ok(())
}

/// Keeps the player's note on one of their games.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn set_note(log: tauri::State<'_, GameLog>, ended_at: i64, note: String) -> Result<(), Error> {
    let mut history = log.history();
    if history.annotate(ended_at, &note) {
        history.save(&log.path)?;
    }
    Ok(())
}

/// Where the player stands in the client's queue. `None` while the client is closed.
#[tauri::command]
async fn queue_phase() -> Option<lcu::lobby::Phase> {
    lcu::lobby::phase(&client_rest().await.ok()?).await.ok()
}

/// Queues the player, in the lobby they are in or a new Ranked Solo/Duo one with `roles`.
#[tauri::command]
async fn play(roles: Option<[Role; 2]>) -> Result<lcu::lobby::Phase, Error> {
    Ok(lcu::lobby::play(&client_rest().await?, lcu::lobby::RANKED_SOLO, roles).await?)
}

/// Accepts the match found, on the player's click.
#[tauri::command]
async fn accept_match() -> Result<(), Error> {
    Ok(lcu::lobby::accept(&client_rest().await?).await?)
}

/// Declines the match found, on the player's click.
#[tauri::command]
async fn decline_match() -> Result<(), Error> {
    Ok(lcu::lobby::decline(&client_rest().await?).await?)
}

#[tauri::command]
async fn stop_queue() -> Result<(), Error> {
    Ok(lcu::lobby::stop(&client_rest().await?).await?)
}

/// Seconds of play shown before the moment asked for, to see it coming.
const REPLAY_LEAD: u32 = 15;

/// Opens the replay of `game_id` and plays it from just before `at` seconds, telling the window
/// each step on the way.
#[tauri::command]
async fn watch_moment(
    game_id: u64,
    at: u32,
    on_step: tauri::ipc::Channel<replays::Step>,
) -> Result<lcu::replay::Opened, Error> {
    let rest = client_rest().await?;
    replays::Replays::of_the_game()?.watch(&rest, game_id, at.saturating_sub(REPLAY_LEAD), sender(&on_step)).await
}

/// Opens the game's replay and films its highlights, one video file each, in the player's Videos
/// folder under `Crit`, telling the window each step on the way. They come from Riot's record of
/// the game when Crit has it, else from the kills the game announced as it ran.
#[tauri::command]
async fn make_clips(
    handle: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
    log: tauri::State<'_, GameLog>,
    store: tauri::State<'_, timelines::Store>,
    game_id: u64,
    on_step: tauri::ipc::Channel<replays::Step>,
) -> Result<lcu::replay::Opened, Error> {
    let found = highlights_of(&state, &log, &store, game_id)?;
    let shots: Vec<_> = found.into_iter().map(|h| h.shot).collect();
    if shots.is_empty() {
        return Err(Error::NothingToClip);
    }
    let folder = handle.path().video_dir().map_err(|_| Error::Malformed("no Videos folder"))?.join("Crit");
    std::fs::create_dir_all(&folder)?;
    let rest = client_rest().await?;
    replays::Replays::of_the_game()?.film(&rest, game_id, &shots, &folder, sender(&on_step)).await
}

/// The moments of game `game_id` worth a clip, in the order they are filmed.
fn highlights_of(
    state: &AppState,
    log: &GameLog,
    store: &timelines::Store,
    game_id: u64,
) -> Result<Vec<clips::Highlight>, Error> {
    let kills = log.history().games.iter().rev().find(|g| g.game_id == Some(game_id)).and_then(|g| g.kills.clone());
    match (store.get(game_id), kills) {
        (Some(timeline), _) => Ok(clips::highlights(&timeline)),
        (None, Some(kills)) => Ok(clips::announced_highlights(&kills)),
        (None, None) if state.profiles.is_mock() => Err(Error::NoKills),
        (None, None) => Err(Error::NoTimeline),
    }
}

/// The player's kills in each clip of game `game_id`, in the order the clips are filmed; empty
/// when Crit does not know the game's kills.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn clip_kills(
    state: tauri::State<'_, AppState>,
    log: tauri::State<'_, GameLog>,
    store: tauri::State<'_, timelines::Store>,
    game_id: u64,
) -> Vec<usize> {
    highlights_of(&state, &log, &store, game_id)
        .map_or_else(|_| Vec::new(), |found| found.iter().map(|h| h.kills).collect())
}

/// `path` when it is a file in the folder Crit films its clips to, and nowhere else.
fn own_clip(handle: &tauri::AppHandle, path: &str) -> Result<std::path::PathBuf, Error> {
    let folder = handle.path().video_dir().map_err(|_| Error::Malformed("no Videos folder"))?.join("Crit");
    stories::inside(&folder, std::path::Path::new(path)).ok_or(Error::Malformed("not one of Crit's clips"))
}

/// The bytes of one of the clips Crit filmed, for the window to recut.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command arguments by value")]
fn read_clip(handle: tauri::AppHandle, path: String) -> Result<tauri::ipc::Response, Error> {
    Ok(tauri::ipc::Response::new(std::fs::read(own_clip(&handle, &path)?)?))
}

/// Saves the upright cut of the clip at `clip` beside it, as a file of kind `extension`, and
/// answers where. The video is the request's body.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command arguments by value")]
fn save_story(handle: tauri::AppHandle, request: tauri::ipc::Request<'_>) -> Result<String, Error> {
    let header = |name: &str| request.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or_default().to_owned();
    let tauri::ipc::InvokeBody::Raw(video) = request.body() else {
        return Err(Error::Malformed("a story is sent as bytes"));
    };
    let clip = own_clip(&handle, &stories::unescape(&header("clip")))?;
    let story = stories::beside(&clip, &header("extension")).ok_or(Error::Malformed("not a video file"))?;
    std::fs::write(&story, video)?;
    Ok(story.to_string_lossy().into_owned())
}

/// Sends each step to the window, while it still listens.
fn sender(channel: &tauri::ipc::Channel<replays::Step>) -> impl Fn(replays::Step) + '_ {
    move |step| {
        let _ = channel.send(step);
    }
}

/// Both teams of one of the player's recorded games, as the game showed them at its end. `None`
/// for a game recorded without them.
#[tauri::command]
async fn recorded_teams(
    state: tauri::State<'_, AppState>,
    log: tauri::State<'_, GameLog>,
    ended_at: i64,
) -> Result<Option<[profiles::TeamView; 2]>, Error> {
    let teams = log.history().games.iter().find(|g| g.ended_at == ended_at).and_then(|g| g.teams.clone());
    match teams {
        Some(teams) => Ok(Some(state.show_teams(teams).await?)),
        None => Ok(None),
    }
}

/// The signed-in player's latest games from the client's match history, newest first. `None`
/// without a client or before sign-in.
#[tauri::command]
async fn match_history(state: tauri::State<'_, AppState>) -> Result<Option<Vec<profiles::MatchView>>, Error> {
    let Ok(rest) = client_rest().await else { return Ok(None) };
    state.latest_games(&rest).await
}

/// Both teams of one of the player's games from the client's match history, by its match-v5 id,
/// their line marked. `None` without a client, or when its history does not have the game.
#[tauri::command]
async fn history_teams(
    state: tauri::State<'_, AppState>,
    match_id: String,
) -> Result<Option<[profiles::TeamView; 2]>, Error> {
    let Ok(rest) = client_rest().await else { return Ok(None) };
    state.own_history_teams(&rest, &match_id).await
}

/// How often the app asks the server about the player's duels. Asking is also how the server
/// knows the player is there to be challenged.
const DUEL_EVERY: Duration = Duration::from_secs(3);

/// Follows the signed-in player's duels: asks the server, plays the duel that is on, and tells
/// the window. A challenge that has just arrived asks for the player's attention, wherever Crit is.
fn follow_duels(handle: tauri::AppHandle) {
    tauri::async_runtime::spawn(async move {
        // The game presents Riot's self-signed certificate, on 127.0.0.1 only.
        let Ok(game_http) =
            reqwest::Client::builder().danger_accept_invalid_certs(true).timeout(Duration::from_secs(2)).build()
        else {
            return;
        };
        let mut known: HashSet<String> = HashSet::new();
        let mut throttle = diag::Throttle::new(diag::EVERY);
        loop {
            tokio::time::sleep(DUEL_EVERY).await;
            let state = handle.state::<AppState>();
            let arena = handle.state::<duel::Arena>();
            let accounts = handle.state::<account::Accounts>();
            let (Some(base_url), Some(token), Some(account)) =
                (state.profiles.base_url(), accounts.token(), accounts.account())
            else {
                if arena.latest().is_some() {
                    arena.clear();
                    let _ = handle.emit_to("main", "duels", None::<duel::View>);
                }
                continue;
            };
            // The client plays the duel only when it is signed in to the same account as Crit.
            let mut rest = client_rest().await.ok();
            if let Some(client) = &rest {
                match lcu::identity::me(client).await {
                    Ok(Some(me)) if me.puuid == account.puuid => arena.set_region(me.region),
                    _ => rest = None,
                }
            }
            let Some(region) = arena.region() else { continue };
            let playing = arena.latest().is_some_and(|v| v.home.active.is_some());
            let game: Option<serde_json::Value> = if playing && rest.is_some() {
                match game_http.get(lcu::live::ALL_GAME_DATA_URL).send().await {
                    Ok(response) => response.json().await.ok(),
                    Err(_) => None,
                }
            } else {
                None
            };
            let catalog = state.catalog().await.ok();
            let champion =
                |slug: &str| catalog.and_then(|c| c.champions.iter().find(|ch| ch.slug == slug).map(|ch| ch.id));
            let server = duel::Server { http: &state.http, base_url, token: &token, region };
            match arena.step(&server, &account.puuid, rest.as_ref(), game.as_ref(), champion).await {
                Ok(view) => {
                    let arrived = view.home.incoming.iter().any(|d| !known.contains(&d.id));
                    known = view.home.incoming.iter().map(|d| d.id.clone()).collect();
                    if arrived && let Some(window) = handle.get_webview_window("main") {
                        let _ = window.unminimize();
                        let _ = window.request_user_attention(Some(tauri::UserAttentionType::Critical));
                    }
                    let _ = handle.emit_to("main", "duels", Some(view));
                }
                Err(e) => throttle.warn(&format!("duels: {e}")),
            }
        }
    });
}

/// The Crit server as the signed-in player, or why duels cannot be asked about.
fn duel_server<'a>(state: &'a AppState, arena: &duel::Arena, token: &'a str) -> Result<duel::Server<'a>, Error> {
    let base_url = state.profiles.base_url().ok_or(Error::NoServer)?;
    let region = arena.region().ok_or(Error::ClientNotRunning)?;
    Ok(duel::Server { http: &state.http, base_url, token, region })
}

/// What the last look at the server showed of the player's duels; null when signed out or
/// without a server.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn duel_view(arena: tauri::State<'_, duel::Arena>) -> Option<duel::View> {
    arena.latest()
}

/// Challenges the player `opponent` to a duel on `terms`.
#[tauri::command]
async fn duel_challenge(
    state: tauri::State<'_, AppState>,
    arena: tauri::State<'_, duel::Arena>,
    accounts: tauri::State<'_, account::Accounts>,
    opponent: String,
    terms: crit_types::DuelTerms,
) -> Result<crit_types::Duel, Error> {
    let token = accounts.token().ok_or(Error::NotSignedIn)?;
    duel_server(&state, &arena, &token)?.challenge(&crit_types::DuelChallenge { opponent, terms }).await
}

/// Answers the challenge `id`: `accept`, `decline`, or `cancel` for the player's own.
#[tauri::command]
async fn duel_answer(
    state: tauri::State<'_, AppState>,
    arena: tauri::State<'_, duel::Arena>,
    accounts: tauri::State<'_, account::Accounts>,
    id: String,
    answer: String,
) -> Result<crit_types::Duel, Error> {
    let token = accounts.token().ok_or(Error::NotSignedIn)?;
    if !["accept", "decline", "cancel"].contains(&answer.as_str()) {
        return Err(Error::Malformed("no such answer"));
    }
    duel_server(&state, &arena, &token)?.answer(&id, &answer).await
}

/// Waits in the duel queue, or leaves it.
#[tauri::command]
async fn duel_queue(
    state: tauri::State<'_, AppState>,
    arena: tauri::State<'_, duel::Arena>,
    accounts: tauri::State<'_, account::Accounts>,
    wait: bool,
) -> Result<(), Error> {
    let token = accounts.token().ok_or(Error::NotSignedIn)?;
    duel_server(&state, &arena, &token)?.queue(wait).await
}

/// The duel season of the player's region and its standings.
#[tauri::command]
async fn duel_season(
    state: tauri::State<'_, AppState>,
    arena: tauri::State<'_, duel::Arena>,
    accounts: tauri::State<'_, account::Accounts>,
) -> Result<crit_types::DuelStandings, Error> {
    let token = accounts.token().ok_or(Error::NotSignedIn)?;
    duel_server(&state, &arena, &token)?.season().await
}

/// Joins the duel season of the player's region.
#[tauri::command]
async fn duel_join(
    state: tauri::State<'_, AppState>,
    arena: tauri::State<'_, duel::Arena>,
    accounts: tauri::State<'_, account::Accounts>,
) -> Result<crit_types::DuelSeason, Error> {
    let token = accounts.token().ok_or(Error::NotSignedIn)?;
    duel_server(&state, &arena, &token)?.join().await
}

/// The enemy who played the player's role in a game, to challenge after it.
#[derive(Debug, Clone, PartialEq, Serialize)]
struct DuelTarget {
    player: crit_types::DuelPlayer,
    /// What they played, and what the player did.
    champion: ChampionId,
    mine: ChampionId,
    presence: crit_types::DuelPresence,
}

/// Who the player can challenge after game `game_id`: the enemy in their role, when that player
/// is on Crit. Null when the game names no such enemy, or duels cannot be asked about.
#[tauri::command]
async fn duel_target(
    state: tauri::State<'_, AppState>,
    arena: tauri::State<'_, duel::Arena>,
    accounts: tauri::State<'_, account::Accounts>,
    game_id: u64,
) -> Result<Option<DuelTarget>, Error> {
    let (Some(token), Some(account)) = (accounts.token(), accounts.account()) else { return Ok(None) };
    let Ok(server) = duel_server(&state, &arena, &token) else { return Ok(None) };
    let Ok(rest) = client_rest().await else { return Ok(None) };
    let Some(game) = lcu::match_history::game(&rest, game_id).await? else { return Ok(None) };
    let Some((mine, theirs)) = lcu::match_history::laners(&game, &account.puuid) else { return Ok(None) };
    let presence = server.presence(&theirs.puuid).await?;
    Ok(Some(DuelTarget {
        player: crit_types::DuelPlayer { puuid: theirs.puuid, name: theirs.name },
        champion: theirs.champion,
        mine: mine.champion,
        presence,
    }))
}

/// The runes of the page the player has selected in the client, to set a duel to; empty without
/// a client.
#[tauri::command]
async fn duel_runes() -> Vec<u32> {
    let Ok(rest) = client_rest().await else { return Vec::new() };
    lcu::duel::current_runes(&rest).await.unwrap_or_default()
}

/// The session token to share group names with, when the player signed in to Crit is the League
/// account `puuid`: a group's name is its members', and the server knows a member by their sign-in.
fn sharing_as(accounts: &account::Accounts, puuid: &str) -> Option<String> {
    accounts.account().filter(|account| account.puuid == puuid).and_then(|_| accounts.token())
}

/// The groups the player keeps queuing with, from every game the client's match history has
/// shown the app; the games it lists now are read first when the client is there. A group's name
/// is the one its members share when the player is signed in to Crit, and a name only this
/// computer has is sent for the others then; otherwise the names are this computer's.
#[tauri::command]
async fn groups(
    state: tauri::State<'_, AppState>,
    store: tauri::State<'_, groups::Store>,
    players: tauri::State<'_, player::Players>,
    accounts: tauri::State<'_, account::Accounts>,
) -> Result<groups::Groups, Error> {
    let mut puuid = players.puuid();
    if let Ok(rest) = client_rest().await
        && let Ok(Some(me)) = lcu::identity::me(&rest).await
    {
        store.refresh(&rest, &me.puuid).await;
        puuid = Some(me.puuid);
    }
    let Some(puuid) = puuid else { return Ok(groups::Groups::default()) };
    if let Some(token) = sharing_as(&accounts, &puuid)
        && let Ok(Some(shared)) = state.profiles.group_names(&state.http, &token).await
    {
        for (key, group) in store.share(&puuid, &shared) {
            if state.profiles.name_group(&state.http, &token, &group).await.is_ok() {
                store.sent(&puuid, &key);
            }
        }
    }
    Ok(store.groups(&puuid))
}

/// Names one of the player's groups; an empty name takes it away. Signed in to Crit, the name is
/// for every member of the group.
///
/// # Errors
/// When the name cannot be saved, or the server does not take it: it is then this computer's alone.
#[tauri::command]
async fn name_group(
    state: tauri::State<'_, AppState>,
    store: tauri::State<'_, groups::Store>,
    players: tauri::State<'_, player::Players>,
    accounts: tauri::State<'_, account::Accounts>,
    key: String,
    name: String,
) -> Result<(), Error> {
    let puuid = players.puuid().ok_or(Error::Malformed("no player to name a group for"))?;
    store.name(&puuid, &key, &name)?;
    if let Some(token) = sharing_as(&accounts, &puuid) {
        let group =
            crit_types::GroupName { members: groups::Store::members(&puuid, &key), name: name.trim().to_owned() };
        if state.profiles.name_group(&state.http, &token, &group).await? {
            store.sent(&puuid, &key);
        }
    }
    Ok(())
}

/// The recorded games of the player the client last showed, newest first.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn games(log: tauri::State<'_, GameLog>, players: tauri::State<'_, player::Players>) -> Vec<history::GameRecord> {
    log.history().of(players.puuid().as_deref()).rev().cloned().collect()
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn goals(goals: tauri::State<'_, Goals>, players: tauri::State<'_, player::Players>) -> goals::GoalSummary {
    goals.summary(players.puuid().as_deref())
}

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn set_goal(
    goals: tauri::State<'_, Goals>,
    players: tauri::State<'_, player::Players>,
    goal: Option<goals::Goal>,
) -> Result<goals::GoalSummary, Error> {
    Ok(goals.set(goal, players.puuid().as_deref())?)
}

/// What each champion gains at level 6, for the draft and the running game.
#[tauri::command]
async fn level_six(state: tauri::State<'_, AppState>, champions: Vec<ChampionId>) -> Result<Vec<LevelSix>, Error> {
    state.level_six(&champions).await
}

/// The player's champion against the lane opponent, level by level; null when it cannot be worked out.
#[tauri::command]
async fn lane_levels(
    state: tauri::State<'_, AppState>,
    mine: ChampionId,
    theirs: ChampionId,
) -> Result<Option<Vec<LaneLevel>>, Error> {
    state.lane_levels(mine, theirs).await
}

/// Crit's calls for `patch`, the current one when absent; null without the stats server.
#[tauri::command]
async fn patch_calls(
    state: tauri::State<'_, AppState>,
    patch: Option<Patch>,
) -> Result<Option<patch_calls::PatchCalls>, Error> {
    state.patch_calls(patch).await
}

/// What changed in `patch`, the current one when absent, since the patch before it.
#[tauri::command]
async fn patch_notes(
    state: tauri::State<'_, AppState>,
    patch: Option<Patch>,
) -> Result<patch_notes::PatchNotes, Error> {
    state.patch_notes(patch).await
}

/// The player's Riot ID, level, icon, Solo/Duo rank and platform: as the client shows them now,
/// or, without a client or before sign-in, as it last did, with when. `None` before the client
/// has ever shown a player. The games Crit shows are this player's, so the window reads them
/// again when the client shows another one.
#[tauri::command]
async fn me(
    handle: tauri::AppHandle,
    players: tauri::State<'_, player::Players>,
) -> Result<Option<player::Shown>, Error> {
    let now = match client_rest().await {
        // A client still starting answers with errors: the last player stands until it knows.
        Ok(rest) => match lcu::card::card(&rest).await.ok().flatten() {
            // The platform the client is signed in to; `None` only if the client does not say.
            Some(card) => Some((card, lcu::identity::platform(&rest).await)),
            None => None,
        },
        Err(_) => None,
    };
    let Some((card, region)) = now else { return Ok(players.last()) };
    let (shown, another, written) = players.see(card, region, now_millis());
    if let Err(e) = written {
        eprintln!("could not keep the player: {e}");
    }
    if another {
        let _ = handle.emit_to("main", "games", ());
        let _ = handle.emit_to("main", "goals", handle.state::<Goals>().summary(Some(&shown.card.puuid)));
        // The overlay stands where this player left it, and the app is as they set it.
        let theirs = handle.state::<settings::Store>().of(Some(&shown.card.puuid));
        if let Err(e) = place_overlay(&handle, &theirs.overlay) {
            eprintln!("could not place the overlay: {e}");
        }
        let _ = handle.emit("settings", &theirs.prefs);
    }
    Ok(Some(shown))
}

/// Shows a champion as the player's ban or pick in the client's champion select, hovered and never
/// locked in. Only ever run from the player's click. `false` when they have no ban or pick left.
#[tauri::command]
async fn hover_champion(kind: lcu::champ_select::Action, champion: ChampionId) -> Result<bool, Error> {
    Ok(lcu::champ_select::hover(&client_rest().await?, kind, champion).await?)
}

/// The champions the player the client last showed banned lately, oldest first.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn my_bans(bans: tauri::State<'_, bans::Bans>, players: tauri::State<'_, player::Players>) -> Vec<ChampionId> {
    players.puuid().map_or_default(|owner| bans.of(&owner))
}

/// The champions the signed-in player plays lately, most recent first. Empty without a client.
#[tauri::command]
async fn my_champions() -> Result<Vec<ChampionId>, Error> {
    let Ok(rest) = client_rest().await else { return Ok(Vec::new()) };
    Ok(lcu::mastery::played_champions(&rest).await?.into_iter().map(ChampionId).collect())
}

#[tauri::command]
async fn benchmark(
    state: tauri::State<'_, AppState>,
    slug: String,
    role: Role,
    rank: RankFilter,
) -> Result<Option<crit_types::Benchmark>, Error> {
    state.benchmark(&slug, role, rank).await
}

#[tauri::command]
async fn matchups(
    state: tauri::State<'_, AppState>,
    champions: Vec<ChampionId>,
    role: Role,
    rank: RankFilter,
) -> Result<Vec<Matchups>, Error> {
    state.matchups(&champions, role, rank).await
}

/// As the UI labels roles.
const fn role_label(role: Role) -> &'static str {
    match role {
        Role::Top => "Top",
        Role::Jungle => "Jungle",
        Role::Middle => "Mid",
        Role::Bottom => "Bot",
        Role::Utility => "Support",
    }
}

/// The running client's REST API, from the lockfile it writes while it runs.
async fn client_rest() -> Result<Rest, Error> {
    let contents =
        tokio::fs::read_to_string(lcu::client::lockfile_path()).await.map_err(|_| Error::ClientNotRunning)?;
    let lockfile = lcu::lockfile::Lockfile::parse(&contents).map_err(|_| Error::ClientNotRunning)?;
    Ok(Rest::for_lockfile(&lockfile)?)
}

#[tauri::command]
async fn import_runes(
    state: tauri::State<'_, AppState>,
    slug: String,
    role: Role,
    rank: RankFilter,
    choice: usize,
) -> Result<Option<String>, Error> {
    state.import_runes(&client_rest().await?, &slug, role, rank, choice).await
}

#[tauri::command]
async fn import_spells(
    state: tauri::State<'_, AppState>,
    slug: String,
    role: Role,
    rank: RankFilter,
    choice: usize,
) -> Result<(), Error> {
    state.import_spells(&client_rest().await?, &slug, role, rank, choice).await
}

#[tauri::command]
async fn import_items(
    state: tauri::State<'_, AppState>,
    slug: String,
    role: Role,
    rank: RankFilter,
    choice: usize,
) -> Result<(), Error> {
    state.import_items(&client_rest().await?, &slug, role, rank, choice).await
}

/// The champion select the client is in, if any. The watcher keeps it current and emits
/// `champ-select` on each change; the UI reads it once on start.
#[derive(Debug, Default)]
struct LiveClient(std::sync::Mutex<Option<ChampSelect>>);

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn champ_select(live: tauri::State<'_, LiveClient>) -> Option<ChampSelect> {
    live.0.lock().ok().and_then(|current| current.clone())
}

/// The players of the game running now, from the loading screen on. The poller keeps it current
/// and emits `live-game` on each change; the UI reads it once on start.
#[derive(Debug, Default)]
struct LiveGamePlayers(std::sync::Mutex<Option<Vec<LivePlayer>>>);

#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes command state by value")]
fn live_game(live: tauri::State<'_, LiveGamePlayers>) -> Option<Vec<LivePlayer>> {
    live.0.lock().ok().and_then(|current| current.clone())
}

/// A small, transparent window over the game that the mouse passes through and that never takes
/// focus from it, hidden until shown.
fn over_game(
    app: &tauri::App,
    label: &str,
    title: &str,
    (width, height): (f64, f64),
    browser_args: &str,
) -> tauri::Result<tauri::WebviewWindow> {
    let window = tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::default())
        .title(title)
        .inner_size(width, height)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .focusable(false)
        .focused(false)
        .visible(false)
        // WebView2 refuses a second webview whose browser arguments differ from the first's.
        .additional_browser_args(browser_args)
        .build()?;
    window.set_ignore_cursor_events(true)?;
    Ok(window)
}

/// Logical pixels as physical ones on a monitor of `scale`.
#[expect(clippy::cast_possible_truncation, reason = "a length on a screen")]
fn physical(logical: f64, scale: f64) -> i32 {
    (logical * scale).round() as i32
}

/// The overlay's widgets, each a window over the game.
fn overlay_windows(app: &tauri::App, browser_args: &str) -> tauri::Result<Vec<tauri::WebviewWindow>> {
    overlay::Widget::ALL
        .into_iter()
        .map(|widget| {
            over_game(app, widget.label(), "Crit overlay", (overlay::Widget::WIDTH, widget.height()), browser_args)
        })
        .collect()
}

/// Puts each overlay widget where `left` says the player left it, while a monitor still shows that
/// corner. One never moved goes under the widget before it, the first at the top right of the main
/// monitor: until the player drags them apart, they stand as one column.
fn place_overlay(
    app: &tauri::AppHandle,
    left: &std::collections::BTreeMap<String, tab::Placement>,
) -> tauri::Result<()> {
    /// Between two widgets of the column.
    const GAP: f64 = 8.0;
    let mut below = None;
    for widget in overlay::Widget::ALL {
        let Some(window) = app.get_webview_window(widget.label()) else { continue };
        let on_screen =
            |p: &&tab::Placement| matches!(window.monitor_from_point(f64::from(p.x), f64::from(p.y)), Ok(Some(_)));
        let at = match (left.get(widget.label()).filter(on_screen), below, window.primary_monitor()?) {
            (Some(p), ..) => Some((p.x, p.y)),
            (None, Some(below), _) => Some(below),
            (None, None, Some(monitor)) => {
                let (corner, scale) = (monitor.position(), monitor.scale_factor());
                let right = corner.x.saturating_add_unsigned(monitor.size().width);
                Some((right - physical(overlay::Widget::WIDTH + 20.0, scale), corner.y + physical(120.0, scale)))
            }
            (None, None, None) => None,
        };
        if let Some((x, y)) = at {
            window.set_position(tauri::PhysicalPosition::new(x, y))?;
            below = Some((x, y + physical(widget.height() + GAP, window.scale_factor()?)));
        }
    }
    Ok(())
}

/// While a game runs and Tab is down, the overlay's widgets take the mouse so the player can drag
/// each, and their windows hear `overlay-held`. Letting go keeps where each was left, in the
/// settings of the player the client last showed.
fn hold_overlay_on_tab(
    handle: tauri::AppHandle,
    widgets: Vec<tauri::WebviewWindow>,
    game: tokio::sync::watch::Receiver<bool>,
) {
    tauri::async_runtime::spawn(tab::watch(game, tab::POLL, tab::tab_down, move |held| {
        for window in &widgets {
            let _ = window.set_ignore_cursor_events(!held);
            let _ = handle.emit_to(window.label(), "overlay-held", held);
        }
        if held {
            return;
        }
        let left: Vec<_> = widgets
            .iter()
            .filter_map(|window| Some((window.label().to_owned(), window.outer_position().ok()?)))
            .collect();
        let owner = handle.state::<player::Players>().puuid();
        let kept = handle.state::<settings::Store>().change(owner.as_deref(), |settings| {
            settings.overlay.extend(left.into_iter().map(|(label, at)| (label, tab::Placement { x: at.x, y: at.y })));
        });
        if let Err(e) = kept {
            eprintln!("could not keep where the overlay was left: {e}");
        }
    }));
}

#[tauri::command]
async fn profile(
    state: tauri::State<'_, AppState>,
    region: Region,
    riot_id: String,
) -> Result<profiles::ProfileView, Error> {
    state.profile(region, &riot_id).await
}

/// Both teams of one of a player's games, the player's line marked. `None` for a game Riot does
/// not have.
#[tauri::command]
async fn match_detail(
    state: tauri::State<'_, AppState>,
    region: Region,
    riot_id: String,
    match_id: String,
) -> Result<Option<profiles::MatchDetailView>, Error> {
    let owner = RiotId::parse(&riot_id).ok_or(Error::InvalidRiotId)?;
    let champions: Vec<ChampionId> = state.catalog().await?.champions.iter().map(|c| c.id).collect();
    let data = state.game_data().await?;
    let detail = state.profiles.match_detail(&state.http, region, &owner, &match_id, &champions, data).await?;
    Ok(detail.map(|d| profiles::resolve_detail(d, &owner, data)))
}

/// Every store item with the store's description, for the item tooltip.
#[tauri::command]
async fn items(state: tauri::State<'_, AppState>) -> Result<Vec<ddragon::ItemDetail>, Error> {
    Ok(state.game_data().await?.item_details.clone())
}

#[tauri::command]
async fn check_update(
    app: tauri::AppHandle,
    pending: tauri::State<'_, updater::PendingUpdate>,
) -> Result<Option<String>, Error> {
    updater::check(&app, &pending).await
}

#[tauri::command]
async fn install_update(pending: tauri::State<'_, updater::PendingUpdate>) -> Result<(), Error> {
    updater::install(&pending).await
}

/// The `WebView2` arguments for every window. Chromium stops painting a window it finds covered and
/// slows the timers of a page it thinks is hidden; over a full-screen game the overlay's numbers
/// froze. Chromium reads only the last `--disable-features`, so the features wry disables by
/// default (`msWebOOUI`, `msPdfOOUI`, `msSmartScreenProtection`) share the one switch.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion \
     --disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling";

/// `WebView2` lets `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` add browser arguments, but the arguments a
/// window sets replace it. msedgedriver opens its `DevTools` port through that variable, so its value
/// is appended for `WebDriver` to attach.
fn browser_args(from_env: Option<&str>) -> String {
    match from_env.map(str::trim).filter(|args| !args.is_empty()) {
        Some(args) => format!("{BROWSER_ARGS} {args}"),
        None => BROWSER_ARGS.to_owned(),
    }
}

/// Keeps the current champion select and emits `champ-select` on each change, for the app's life.
fn follow_champ_select(handle: tauri::AppHandle) {
    let (sessions, mut changes) = tokio::sync::watch::channel(None);
    tauri::async_runtime::spawn(client::watch(lcu::client::lockfile_path(), Duration::from_secs(2), move |select| {
        sessions.send_replace(select);
    }));
    tauri::async_runtime::spawn(async move {
        let mut my_ban = None;
        while changes.changed().await.is_ok() {
            let mut select = changes.borrow_and_update().clone();
            if let Some(select) = select.as_mut() {
                handle.state::<AppState>().show_select_skins(select).await;
            }
            // A champion select that ends leaves the player's ban with their account.
            let banned = match (&select, std::mem::take(&mut my_ban)) {
                (Some(select), _) => {
                    my_ban = select.my_ban;
                    None
                }
                (None, banned) => banned,
            };
            if let (Some(champion), Some(owner)) = (banned, handle.state::<player::Players>().puuid())
                && let Err(e) = handle.state::<bans::Bans>().keep(&owner, champion)
            {
                eprintln!("could not keep the ban: {e}");
            }
            if let Ok(mut current) = handle.state::<LiveClient>().0.lock() {
                current.clone_from(&select);
            }
            // Only fails once the app is closing.
            let _ = handle.emit("champ-select", select);
        }
    });
}

/// Puts the skill glow around the button of the skill a point is waiting for, or hides it.
async fn place_glow(window: &tauri::WebviewWindow, champion: &str, skill: Option<overlay::NextSkill>) {
    let config = hud::config_dir(&lcu::client::lockfile_path());
    let monitor = || {
        let monitor = window.primary_monitor().ok().flatten()?;
        let (at, size) = (monitor.position(), monitor.size());
        Some(hud::Rect { x: at.x, y: at.y, width: size.width, height: size.height })
    };
    let _ = match hud::glow(skill, champion, &config, hud::client_rect, monitor).await {
        Some(at) => window
            .set_position(tauri::PhysicalPosition::new(at.x, at.y))
            .and_then(|()| window.set_size(tauri::PhysicalSize::new(at.width, at.height)))
            .and_then(|()| window.show()),
        None => window.hide(),
    };
}

/// What the player the client last showed chose on the settings page.
fn prefs_now(handle: &tauri::AppHandle) -> settings::Prefs {
    let owner = handle.state::<player::Players>().puuid();
    handle.state::<settings::Store>().of(owner.as_deref()).prefs
}

/// What the player chose on the settings page: the defaults before they chose anything.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes the handle by value")]
fn settings(handle: tauri::AppHandle) -> settings::Prefs {
    prefs_now(&handle)
}

/// Keeps what the player chose on the settings page, and tells every window.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes the handle by value")]
fn set_settings(handle: tauri::AppHandle, prefs: settings::Prefs) -> Result<settings::Prefs, Error> {
    let owner = handle.state::<player::Players>().puuid();
    handle.state::<settings::Store>().change(owner.as_deref(), |settings| settings.prefs = prefs.clone())?;
    let _ = handle.emit("settings", &prefs);
    Ok(prefs)
}

/// Puts the overlay's widgets back where they stand before the player moves any.
#[tauri::command]
#[expect(clippy::needless_pass_by_value, reason = "Tauri passes the handle by value")]
fn reset_overlay(handle: tauri::AppHandle) -> Result<(), Error> {
    let owner = handle.state::<player::Players>().puuid();
    handle.state::<settings::Store>().change(owner.as_deref(), |settings| settings.overlay.clear())?;
    Ok(place_overlay(&handle, &std::collections::BTreeMap::new()).map_err(std::io::Error::other)?)
}

/// Game time from which the game has started: the loading screen holds its clock under a second.
const STARTED: f64 = 1.0;

/// Follows each snapshot of the running game: its players for the main window, the overlay's
/// widgets, the skill glow, and the game's record once it ends.
async fn follow_game(
    handle: tauri::AppHandle,
    widgets: Vec<tauri::WebviewWindow>,
    glow: tauri::WebviewWindow,
    game_shown: tokio::sync::watch::Sender<bool>,
    mut snapshots: tokio::sync::watch::Receiver<Option<LiveGame>>,
) {
    while snapshots.changed().await.is_ok() {
        let mut game = snapshots.borrow_and_update().clone();
        if let Some(game) = game.as_mut() {
            handle.state::<AppState>().show_skins(&mut game.players).await;
        }
        let players = game.as_ref().map(|g| g.players.clone());
        let changed = handle.state::<LiveGamePlayers>().0.lock().is_ok_and(|mut current| {
            let changed = *current != players;
            current.clone_from(&players);
            changed
        });
        if changed {
            let _ = handle.emit_to("main", "live-game", players);
        }
        let champion = game.as_ref().map_or_default(|g| g.champion.clone());
        // The loading screen answers as a game at 0:00: nothing stands over it until the game starts.
        let started = game.as_ref().is_some_and(|g| g.game_time >= STARTED);
        let shown = overlay_for(&handle, game).await;
        // Read each time, so a change on the settings page shows within the second.
        let prefs = prefs_now(&handle);
        let next_skill = shown.as_ref().and_then(|o| o.next_skill).filter(|_| prefs.skill_glow && started);
        place_glow(&glow, &champion, next_skill).await;
        let showing = shown.is_some() && started;
        game_shown.send_if_modified(|was| std::mem::replace(was, showing) != showing);
        for window in &widgets {
            let _ = if showing && prefs.shows(window.label()) { window.show() } else { window.hide() };
            let _ = handle.emit_to(window.label(), "overlay", &shown);
        }
    }
}

/// Opens the app's stores and the windows over the game, and starts following the client and
/// the game.
fn setup(app: &mut tauri::App, browser_args: &str) -> Result<(), Box<dyn std::error::Error>> {
    if let Err(e) = diag::init(&app.path().app_log_dir()?) {
        eprintln!("could not start the log: {e}");
    }

    let data_dir = app.path().app_data_dir()?;
    app.manage(Goals::open(goals::book_path(&data_dir)));
    app.manage(groups::Store::open(groups::book_path(&data_dir)));
    app.manage(duel::Arena::default());
    follow_duels(app.handle().clone());
    app.manage(GameLog::open(history::history_path(&data_dir)));
    app.manage(timelines::Store::new(&data_dir));
    app.manage(account::Accounts::open(account::account_path(&data_dir)));
    app.manage(bans::Bans::open(bans::bans_path(&data_dir)));
    app.manage(live_view::Latest::default());
    // Every store is there before a window over the game is made: making one lets the windows
    // already open run their commands, which read the stores.
    app.manage(player::Players::open(player::player_path(&data_dir)));
    app.manage(settings::Store::open(settings::settings_path(&data_dir), || settings::Settings {
        overlay: tab::placements_before_settings(&data_dir),
        ..settings::Settings::default()
    }));
    follow_champ_select(app.handle().clone());
    let widgets = overlay_windows(app, browser_args)?;
    let owner = app.state::<player::Players>().puuid();
    place_overlay(app.handle(), &app.state::<settings::Store>().of(owner.as_deref()).overlay)?;
    let windows = widgets.clone();
    let glow = over_game(app, "glow", "Crit skill glow", (66.0, 66.0), browser_args)?;
    let (game_shown, shown_rx) = tokio::sync::watch::channel(false);
    hold_overlay_on_tab(app.handle().clone(), widgets, shown_rx);
    let (games, snapshots) = tokio::sync::watch::channel(None);
    tauri::async_runtime::spawn(game::watch(
        lcu::live::ALL_GAME_DATA_URL.to_owned(),
        Duration::from_secs(1),
        game::SILENCE,
        || async { client_rest().await.ok() },
        move |game| {
            games.send_replace(game);
        },
    ));
    tauri::async_runtime::spawn(live_view::run(app.handle().clone(), snapshots.clone()));
    tauri::async_runtime::spawn(follow_game(app.handle().clone(), windows, glow, game_shown, snapshots));
    tauri::async_runtime::spawn(backfill_scoreboards(app.handle().clone()));
    Ok(())
}

/// Closing the main window quits Crit. The windows over the game stay open, hidden, between games,
/// and Tauri quits only once the last window is gone, so they close with it.
fn quit_with_main<R: tauri::Runtime>(app: &tauri::AppHandle<R>, event: tauri::RunEvent) {
    if let tauri::RunEvent::WindowEvent { label, event: tauri::WindowEvent::CloseRequested { .. }, .. } = event
        && label == "main"
    {
        for window in app.webview_windows().into_values() {
            // Only fails for a window already gone.
            let _ = window.destroy();
        }
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let http = reqwest::Client::builder().user_agent(concat!("Crit/", env!("CARGO_PKG_VERSION"))).build()?;
    let mut state = AppState::new(http, ddragon::BASE_URL.to_owned(), StatsSource::from_env());
    state.profiles = StatsSource::profiles_from_env();
    state.cdragon_url = Some(CDRAGON_URL.to_owned());

    let mut context = tauri::generate_context!();
    renamed::adopt(&context.config().identifier);
    let args = browser_args(std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok().as_deref());
    for window in &mut context.config_mut().app.windows {
        window.additional_browser_args = Some(args.clone());
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .manage(state)
        .manage(updater::PendingUpdate::default())
        .manage(LiveClient::default())
        .manage(LiveGamePlayers::default())
        .setup(move |app| setup(app, &args))
        .invoke_handler(tauri::generate_handler![
            settings,
            set_settings,
            reset_overlay,
            games,
            make_clips,
            clip_kills,
            read_clip,
            save_story,
            play,
            queue_phase,
            accept_match,
            decline_match,
            set_note,
            submit_game,
            boards,
            badge_boards,
            badge_rarity,
            account,
            sign_in,
            sign_out,
            stop_queue,
            timelines,
            watch_moment,
            catalog,
            champion,
            stats,
            build,
            benchmark,
            matchups,
            champ_select,
            live_game,
            live_view::live_view,
            import_runes,
            import_spells,
            import_items,
            profile,
            match_detail,
            items,
            recorded_teams,
            match_history,
            history_teams,
            goals,
            groups,
            name_group,
            duel_view,
            duel_challenge,
            duel_answer,
            duel_queue,
            duel_season,
            duel_join,
            duel_target,
            duel_runes,
            set_goal,
            lane_levels,
            level_six,
            patch_calls,
            patch_notes,
            my_champions,
            my_bans,
            hover_champion,
            me,
            check_update,
            install_update,
            open_log_folder
        ])
        .build(context)?
        .run(quit_with_main);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_game_is_recorded_once_and_kept_across_restarts() {
        let dir = std::env::temp_dir().join(format!("crit-app-games-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = history::history_path(&dir);
        let read = |name: &str| {
            let fixture = format!("{}/../../../crates/lcu/fixtures/live/{name}.json", env!("CARGO_MANIFEST_DIR"));
            lcu::live::parse(&serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap()).unwrap()
        };

        let log = GameLog::open(path.clone());
        for name in ["early", "mid", "late", "ended"] {
            let seen = log.follow(&read(name), None);
            let clear = clear::Split { camp: 0, at: 0.0, best: None, goal: None, over: name != "early" };
            assert_eq!((seen.clear, seen.respawns), (Some(clear), vec![]), "{name}: a jungler's clear stays all game");
            assert_eq!(seen.deaths.len(), read(name).deaths as usize, "{name}: each death, as the review keeps it");
            assert_eq!(seen.usual_vision, None, "no games kept yet");
        }
        let met = goals::GoalResult { goal: goals::Goal::Deaths { max: 5 }, value: 5.0, met: true };
        let ended = history::Ended {
            at: 7,
            game_id: Some(42),
            patch: Some("16.23".into()),
            goal: Some(met),
            ..Default::default()
        };
        log.finish_game(ended).unwrap();
        log.finish_game(history::Ended { at: 8, ..history::Ended::default() }).unwrap();

        let reopened = GameLog::open(path);
        let games = reopened.history().games.clone();
        assert_eq!(games.len(), 1, "one game, kept once");
        assert_eq!((games[0].ended_at, games[0].won, games[0].deaths.len()), (7, Some(true), 5));
        assert_eq!(games[0].goal, Some(met), "with how the focus goal went");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn the_end_of_game_scoreboard_is_kept_with_its_game_and_shown_in_skins_with_art() {
        use wiremock::matchers::path;
        use wiremock::{Mock, ResponseTemplate};

        let dir = std::env::temp_dir().join(format!("crit-app-teams-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (state, server) = state_with_ahri().await;
        ddragon::tests::serve_game_data(&server).await;
        let lcu = wiremock::MockServer::start().await;
        let line = |champion: u32, local: bool, skin: &str| {
            serde_json::json!({
                "championId": champion, "isLocalPlayer": local, "riotIdGameName": "Someone", "riotIdTagLine": "EUW",
                "items": [3089, 0, 0, 0, 0, 0, 3340], "spell1Id": 4, "spell2Id": 14, "detectedTeamPosition": "MIDDLE",
                "skinTilePath": skin, "stats": { "CHAMPIONS_KILLED": 5, "NUM_DEATHS": 2, "ASSISTS": 9, "LEVEL": 16,
                    "MINIONS_KILLED": 190, "NEUTRAL_MINIONS_KILLED": 8, "GOLD_EARNED": 12_000,
                    "TOTAL_DAMAGE_DEALT_TO_CHAMPIONS": 23_874 }
            })
        };
        let block = serde_json::json!({ "gameId": 42, "teams": [
            { "teamId": 100, "isWinningTeam": true, "players": [line(103, true, "/v1/champion-tiles/103/103008.jpg")] },
            { "teamId": 200, "isWinningTeam": false, "players": [line(62, false, "")] }
        ] });
        Mock::given(path("/lol-gameflow/v1/gameflow-phase"))
            .respond_with(ResponseTemplate::new(200).set_body_json("EndOfGame"))
            .mount(&lcu)
            .await;
        Mock::given(path(lcu::end_of_game::STATS_URI))
            .respond_with(ResponseTemplate::new(200).set_body_json(block))
            .mount(&lcu)
            .await;
        let rest = Rest::new(lcu.uri(), "Basic x".into()).unwrap();
        let log = GameLog::open(history::history_path(&dir));
        log.history().record(history::tests::played(20, 7));

        let wait = Duration::from_millis(50);
        let teams = state.end_of_game(&rest, 42, Duration::from_millis(1), wait).await.unwrap();
        assert!(log.keep_teams(42, teams.clone()).unwrap());
        assert!(!log.keep_teams(7, teams).unwrap(), "no such game");
        assert_eq!(state.end_of_game(&rest, 7, Duration::from_millis(1), wait).await, None, "another game's stats");

        let kept = GameLog::open(history::history_path(&dir)).history().games[0].teams.clone().unwrap();
        let [blue, red] = state.show_teams(kept).await.unwrap();
        let ahri = &blue.players[0];
        assert_eq!((ahri.owner, ahri.champion, ahri.skin, ahri.gold), (true, ChampionId(103), Some(4), Some(12_000)));
        assert_eq!((ahri.creep_score, ahri.summoner_spells.len(), blue.win), (198, 2, Some(true)));
        assert_eq!((red.players[0].champion, red.players[0].skin), (ChampionId(62), None), "no art asked for");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// A client whose match history files game 42 as Ahri's (the player's, by PUUID) against
    /// Wukong, and has no other game.
    async fn match_history() -> (wiremock::MockServer, Rest) {
        use wiremock::matchers::path;
        use wiremock::{Mock, ResponseTemplate};

        let lcu = wiremock::MockServer::start().await;
        let player = |id: u32, team: u16, champion: u32| {
            serde_json::json!({
                "participantId": id, "teamId": team, "championId": champion, "spell1Id": 4, "spell2Id": 14,
                "stats": { "win": team == 100, "champLevel": 16, "kills": 5, "deaths": 2, "assists": 9,
                    "totalMinionsKilled": 190, "neutralMinionsKilled": 8, "goldEarned": 12_000,
                    "totalDamageDealtToChampions": 23_874, "visionScore": 19 },
                "timeline": { "lane": "MIDDLE", "role": "SOLO" }
            })
        };
        let game = serde_json::json!({
            "gameId": 42,
            "participants": [player(1, 100, 103), player(2, 200, 62)],
            "participantIdentities": [
                { "participantId": 1, "player": { "puuid": "puuid-me", "gameName": "Me", "tagLine": "EUW" } },
                { "participantId": 2, "player": { "puuid": "puuid-someone", "gameName": "Someone", "tagLine": "EUW" } }
            ]
        });
        Mock::given(path(lcu::match_history::uri(42)))
            .respond_with(ResponseTemplate::new(200).set_body_json(game))
            .mount(&lcu)
            .await;
        let rest = Rest::new(lcu.uri(), "Basic x".into()).unwrap();
        (lcu, rest)
    }

    #[tokio::test]
    async fn recorded_games_without_a_full_scoreboard_take_the_client_match_historys() {
        let dir = std::env::temp_dir().join(format!("crit-app-history-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (state, _server) = state_with_ahri().await;
        let (_lcu, rest) = match_history().await;
        let me = lcu::identity::Identity { puuid: "puuid-me".into(), region: Region::Euw1 };
        let log = GameLog::open(history::history_path(&dir));
        log.history().record(history::GameRecord { teams: None, player: Some(me), ..history::tests::played(20, 7) });
        log.history().record(history::GameRecord {
            ended_at: 2_000,
            game_id: Some(44),
            ..history::tests::played(20, 7)
        });

        let mut asked = HashSet::new();
        assert_eq!(log.fill_scoreboards(&state, &rest, &mut asked).await.unwrap(), 1);
        assert_eq!(asked, HashSet::from([42, 44]), "each asked once, the newest first");
        assert_eq!(log.fill_scoreboards(&state, &rest, &mut asked).await.unwrap(), 0, "nothing asked again");

        let games = GameLog::open(history::history_path(&dir)).history().games.clone();
        let teams = games[0].teams.clone().expect("kept and saved");
        let ahri = &teams[0].players[0];
        assert_eq!((ahri.champion.as_str(), ahri.me, ahri.gold, ahri.vision), ("Ahri", true, Some(12_000), Some(19)));
        assert!(!teams[1].players[0].me);
        assert!(games[1].wants_scoreboard(), "a game the history does not have keeps the live game's");

        let gone = Rest::new("http://127.0.0.1:9".into(), "Basic x".into()).unwrap();
        assert!(log.fill_scoreboards(&state, &gone, &mut HashSet::new()).await.is_err(), "the client went away");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// The client signed in to EUW1 as `puuid-me`, listing their game 42 as Ahri, and a custom game.
    async fn signed_in(lcu: &wiremock::MockServer) {
        use wiremock::matchers::path;
        use wiremock::{Mock, ResponseTemplate};

        Mock::given(path("/lol-summoner/v1/current-summoner"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({ "puuid": "puuid-me" })))
            .mount(lcu)
            .await;
        Mock::given(path("/lol-platform-config/v1/namespaces/LoginDataPacket/platformId"))
            .respond_with(ResponseTemplate::new(200).set_body_json("EUW1"))
            .mount(lcu)
            .await;
        let listed = |game_id: u64, kind: &str| {
            serde_json::json!({
                "gameId": game_id, "platformId": "EUW1", "gameCreation": 1_000, "gameDuration": 1694, "queueId": 420,
                "mapId": 11, "gameType": kind,
                "participants": [{ "participantId": 1, "teamId": 100, "championId": 103, "spell1Id": 4, "spell2Id": 14,
                    "stats": { "win": true, "champLevel": 16, "kills": 5, "deaths": 2, "assists": 9,
                        "totalMinionsKilled": 190, "neutralMinionsKilled": 8, "item0": 3089, "item6": 9999 },
                    "timeline": { "lane": "MIDDLE", "role": "SOLO" } }],
                "participantIdentities": [{ "participantId": 1, "player": { "puuid": "puuid-me" } }]
            })
        };
        Mock::given(path("/lol-match-history/v1/products/lol/current-summoner/matches"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "platformId": "EUW1", "games": { "games": [listed(42, "MATCHED_GAME"), listed(43, "CUSTOM_GAME")] }
            })))
            .mount(lcu)
            .await;
    }

    #[tokio::test]
    async fn the_players_latest_games_come_from_the_client_resolved_for_display() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        let (lcu, rest) = match_history().await;
        signed_in(&lcu).await;

        let games = state.latest_games(&rest).await.unwrap().expect("signed in");
        assert_eq!(games.len(), 1, "the custom game left out");
        let ahri = &games[0];
        assert_eq!((ahri.id.as_str(), ahri.champion, ahri.role), ("EUW1_42", ChampionId(103), Some(Role::Middle)));
        assert_eq!((ahri.kills, ahri.deaths, ahri.assists, ahri.creep_score), (5, 2, 9, 198));
        assert_eq!(ahri.items.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), ["Rabadon's Deathcap"]);
        assert_eq!(
            (ahri.trinket.as_ref(), ahri.summoner_spells.len()),
            (None, 2),
            "an item the patch lacks is left out"
        );

        let before = wiremock::MockServer::start().await;
        wiremock::Mock::given(wiremock::matchers::path("/lol-summoner/v1/current-summoner"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(serde_json::json!({ "puuid": "" })))
            .mount(&before)
            .await;
        wiremock::Mock::given(wiremock::matchers::path(
            "/lol-platform-config/v1/namespaces/LoginDataPacket/platformId",
        ))
        .respond_with(wiremock::ResponseTemplate::new(200).set_body_json("EUW1"))
        .mount(&before)
        .await;
        let rest = Rest::new(before.uri(), "Basic x".into()).unwrap();
        assert_eq!(state.latest_games(&rest).await.unwrap(), None, "before sign-in");
    }

    #[tokio::test]
    async fn one_of_the_players_games_opens_on_both_teams_from_the_clients_match_history() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        let (lcu, rest) = match_history().await;
        signed_in(&lcu).await;

        let [blue, red] = state.own_history_teams(&rest, "EUW1_42").await.unwrap().expect("filed");
        assert_eq!((blue.players[0].champion, blue.players[0].owner, blue.win), (ChampionId(103), true, Some(true)));
        assert_eq!((red.players[0].champion, red.players[0].owner), (ChampionId(62), false));
        assert_eq!(blue.players[0].gold, Some(12_000));
        assert_eq!(state.own_history_teams(&rest, "EUW1_44").await.unwrap(), None, "not filed");
        assert_eq!(state.own_history_teams(&rest, "EUW1").await.unwrap(), None, "not a match id");
    }

    #[tokio::test]
    async fn a_game_the_client_never_showed_the_end_of_waits_for_its_match_history() {
        let dir = std::env::temp_dir().join(format!("crit-app-soon-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (state, _server) = state_with_ahri().await;
        let (_lcu, rest) = match_history().await;
        let log = GameLog::open(history::history_path(&dir));
        log.history().record(history::GameRecord { ended_at: 1, game_id: Some(44), ..history::tests::played(20, 7) });
        log.history().record(history::tests::played(20, 7));
        let tick = Duration::from_millis(1);

        assert!(fill_scoreboard_soon(&log, &state, &rest, 42, tick, Duration::from_millis(50)).await.unwrap());
        assert!(log.history().games[0].wants_scoreboard(), "only the game that ended is asked about");
        assert!(!fill_scoreboard_soon(&log, &state, &rest, 44, tick, Duration::from_millis(20)).await.unwrap());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_goal_is_followed_through_a_game_and_its_result_kept() {
        let dir = std::env::temp_dir().join(format!("crit-app-goals-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = goals::book_path(&dir);
        let goal = goals::Goal::CsAtTen { target: 50 };
        let fixture = format!("{}/../../../crates/lcu/fixtures/live/mid.json", env!("CARGO_MANIFEST_DIR"));
        let ten_minutes =
            lcu::live::parse(&serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap()).unwrap();
        let mut late = ten_minutes.clone();
        late.game_time = 1_800.0;

        let app = Goals::open(path.clone());
        assert_eq!(app.follow(&ten_minutes, None), None, "no goal set");
        assert_eq!(app.set(Some(goal), None).unwrap().goal, Some(goal));
        let progress = app.follow(&ten_minutes, None).unwrap();
        assert_eq!((progress.value, progress.state), (60.0, goals::State::Met));
        app.follow(&late, None);
        let met = app.finish_game(None).unwrap();
        assert_eq!((met.goal, met.value, met.met), (goal, 60.0, true));
        assert_eq!(app.finish_game(None), None, "no game since");

        let reopened = Goals::open(path);
        let summary = reopened.summary(None);
        assert_eq!((summary.results.len(), summary.streak), (1, 1), "one game, recorded once");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[tokio::test]
    async fn patch_notes_compare_the_catalog_patch_with_the_one_before() {
        let server = ddragon::tests::fake_ddragon().await;
        patch_notes::tests::serve(&server).await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        let notes = state.patch_notes(None).await.unwrap();
        assert_eq!((notes.from.as_str(), notes.to.as_str()), ("16.22", "16.23"));
        state.patch_notes(Patch::from_ddragon_version("16.23")).await.unwrap();
        let older = state.patch_notes(Patch::from_ddragon_version("16.22")).await.unwrap_err();
        assert!(older.to_string().contains("no earlier patch"), "{older}");
        let fetches = server.received_requests().await.unwrap();
        assert_eq!(fetches.iter().filter(|r| r.url.path().ends_with("championFull.json")).count(), 2, "once per patch");
    }

    #[tokio::test]
    async fn a_kit_joins_the_game_file_with_the_tooltips_and_is_read_once() {
        let server = ddragon::tests::fake_ddragon().await;
        let mut detail = ddragon::tests::ahri_file(4);
        detail["data"]["Ahri"]["spells"][0]["tooltip"] =
            "deals <magicDamage>{{ totaldamage }} magic damage</magicDamage>".into();
        wiremock::Mock::given(wiremock::matchers::path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(detail))
            .mount(&server)
            .await;
        // CommunityDragon has not unpacked 16.23 here: only `latest` answers.
        let file: serde_json::Value =
            serde_json::from_str(include_str!("../../../../crates/crit-model/fixtures/ahri-kit.json")).unwrap();
        wiremock::Mock::given(wiremock::matchers::path("/latest/game/data/characters/ahri/ahri.bin.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(file))
            .mount(&server)
            .await;
        let mut state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        assert_eq!(state.kit("Ahri").await, None, "no game files without a place to read them");
        state.kits = Mutex::default();
        state.cdragon_url = Some(server.uri());

        let kit = state.kit("Ahri").await.unwrap();
        assert!(kit.abilities[0].hit.is_some() && kit.abilities[1].hit.is_none(), "{kit:?}");
        // Only the Q's tooltip names its damage here, so the ultimate claims nothing at level 6.
        assert_eq!(state.level_six(&[ChampionId(103), ChampionId(999)]).await.unwrap(), []);
        let lane = state.lane_levels(ChampionId(103), ChampionId(103)).await.unwrap().unwrap();
        assert_eq!(lane.iter().map(|l| l.level).collect::<Vec<_>>(), LANE_LEVELS);
        assert!(lane.iter().all(|l| (l.yours - l.theirs).abs() < 1e-9) && lane[5].yours > lane[0].yours, "{lane:?}");
        assert_eq!(state.lane_levels(ChampionId(103), ChampionId(999)).await.unwrap(), None);
        assert_eq!(kit.abilities[0].cooldown(1), 7.0);
        state.kit("Ahri").await.unwrap();
        assert_eq!(state.kit("Nobody").await, None);
        let fetches = server.received_requests().await.unwrap();
        assert_eq!(fetches.iter().filter(|r| r.url.path().ends_with("ahri.bin.json")).count(), 2, "patch, then latest");
    }

    #[tokio::test]
    async fn patch_calls_need_the_stats_server() {
        let server = ddragon::tests::fake_ddragon().await;
        patch_notes::tests::serve(&server).await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        assert_eq!(state.patch_calls(None).await.unwrap(), None);
    }

    #[tokio::test]
    async fn matchups_skip_champions_missing_from_the_catalog() {
        let server = ddragon::tests::fake_ddragon().await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        let all = state.matchups(&[ChampionId(103), ChampionId(99_999)], Role::Middle, RankFilter::All).await.unwrap();
        assert_eq!(all.iter().map(|m| m.champion).collect::<Vec<_>>(), [ChampionId(103)]);
    }

    #[tokio::test]
    async fn catalog_is_fetched_once() {
        let server = ddragon::tests::fake_ddragon().await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        state.catalog().await.unwrap();
        state.stats(RankFilter::All).await.unwrap();

        let catalog_hits = server
            .received_requests()
            .await
            .unwrap()
            .iter()
            .filter(|r| r.url.path().ends_with("champion.json"))
            .count();
        assert_eq!(catalog_hits, 1);
    }

    #[tokio::test]
    async fn badge_rarity_is_asked_once_a_session_and_empty_offline() {
        use wiremock::matchers::{path, query_param};
        use wiremock::{Mock, ResponseTemplate};

        let server = ddragon::tests::fake_ddragon().await;
        let penta = crit_types::Badge { id: "penta".into(), title: "Penta".into(), description: String::new() };
        let rarity = crit_types::BadgeRarity { badge: penta, games: 2, of: 3_000 };
        Mock::given(path(crit_types::routes::BADGE_RARITY))
            .and(query_param("patch", "16.23"))
            .respond_with(ResponseTemplate::new(200).set_body_json([&rarity]))
            .expect(1)
            .mount(&server)
            .await;
        let online =
            AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Remote { base_url: server.uri() });
        assert_eq!(online.badge_rarity().await.unwrap(), std::slice::from_ref(&rarity));
        assert_eq!(online.badge_rarity().await.unwrap(), [rarity], "asked once");

        let offline = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        assert_eq!(offline.badge_rarity().await.unwrap(), []);
    }

    #[tokio::test]
    async fn mock_stats_cover_every_catalog_champion() {
        let server = ddragon::tests::fake_ddragon().await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        let response = state.stats(RankFilter::Gold).await.unwrap();

        assert!(response.mocked);
        assert_eq!(response.snapshot.patch.as_str(), "16.23");
        let mut champions: Vec<_> = response.snapshot.rows.iter().map(|r| r.champion).collect();
        champions.sort();
        champions.dedup();
        assert_eq!(champions, vec![ChampionId(62), ChampionId(103)]);
    }

    /// Serves the two-champion Data Dragon with Ahri's file, skins included.
    async fn state_with_ahri() -> (AppState, wiremock::MockServer) {
        let server = ddragon::tests::fake_ddragon().await;
        wiremock::Mock::given(wiremock::matchers::path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .mount(&server)
            .await;
        (AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock), server)
    }

    #[tokio::test]
    async fn players_show_in_a_skin_that_has_art() {
        let (state, _server) = state_with_ahri().await;
        let player = |champion: &str, skin| LivePlayer {
            riot_id: None,
            champion: champion.into(),
            position: None,
            ally: true,
            is_me: false,
            skin,
        };
        let mut players =
            [player("Ahri", Some(8)), player("Ahri", Some(14)), player("Ahri", None), player("MonkeyKing", Some(3))];

        state.show_skins(&mut players).await;
        assert_eq!(
            players.map(|p| p.skin),
            [Some(4), Some(14), None, None],
            "a chroma shows its skin, and a champion Data Dragon does not answer for shows none"
        );
    }

    #[tokio::test]
    async fn teammates_in_champion_select_show_in_a_skin_that_has_art() {
        let (state, _server) = state_with_ahri().await;
        let fixture = format!("{}/../../../crates/lcu/fixtures/champ-select/skins.json", env!("CARGO_MANIFEST_DIR"));
        let mut select =
            lcu::champ_select::parse(&serde_json::from_str(&std::fs::read_to_string(fixture).unwrap()).unwrap())
                .unwrap();
        select.allies[1].skin = Some(8);

        state.show_select_skins(&mut select).await;
        let skins: Vec<_> = select.allies.iter().map(|p| (p.champion.map(|c| c.0), p.skin)).collect();
        assert_eq!(
            skins,
            [(Some(234), None), (Some(103), Some(4)), (Some(89), None), (Some(21), None), (Some(85), None)]
        );
    }

    #[tokio::test]
    async fn champion_details_are_fetched_once_and_only_for_known_champions() {
        let server = ddragon::tests::fake_ddragon().await;
        wiremock::Mock::given(wiremock::matchers::path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .expect(1)
            .mount(&server)
            .await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        assert_eq!(state.champion("Ahri").await.unwrap().name, "Ahri");
        assert_eq!(state.champion("Ahri").await.unwrap().name, "Ahri");
        assert!(matches!(state.champion("../../etc").await, Err(Error::Malformed("no such champion"))));
    }

    #[tokio::test]
    async fn builds_resolve_and_static_data_is_fetched_once() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        wiremock::Mock::given(wiremock::matchers::path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .mount(&server)
            .await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        let mid = state.build("Ahri", Role::Middle, RankFilter::All).await.unwrap();
        let top = state.build("Ahri", Role::Top, RankFilter::All).await.unwrap();

        assert_eq!((mid.role, top.role), (Role::Middle, Role::Top));
        assert_eq!(mid.main.starting_items[0].name, "Doran's Ring", "Ahri's first tag is Mage");
        let item_hits =
            server.received_requests().await.unwrap().iter().filter(|r| r.url.path().ends_with("item.json")).count();
        assert_eq!(item_hits, 1);
        assert!(state.build("Nobody", Role::Top, RankFilter::All).await.is_err());
    }

    #[tokio::test]
    async fn the_overlay_follows_one_build_per_champion_and_role() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        wiremock::Mock::given(wiremock::matchers::path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(wiremock::ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .mount(&server)
            .await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        let mut game = LiveGame {
            game_time: 120.0,
            champion: "Ahri".into(),
            position: Some(Role::Middle),
            level: 2,
            ranks: [1, 0, 0, 0],
            creep_score: 14,
            deaths: 0,
            items: vec![],
            ..LiveGame::default()
        };

        let first = state.overlay(&game, overlay::Seen::default()).await.unwrap().unwrap();
        game.level = 3;
        let later = state.overlay(&game, overlay::Seen::default()).await.unwrap().unwrap();

        assert_eq!((first.champion.as_str(), first.role), ("Ahri", Role::Middle));
        assert_eq!(first.items, later.items);
        let expected = state.build("Ahri", Role::Middle, RankFilter::All).await.unwrap();
        let ids = |items: &[overlay::BuildItem]| items.iter().map(|i| i.item.id).collect::<Vec<_>>();
        assert_eq!(ids(&first.items), expected.main.core_items.iter().map(|i| i.id).collect::<Vec<_>>());

        let killer = |slug: &str| history::Death {
            at: 100,
            killer: Some(slug.into()),
            killer_level: Some(3),
            level: 3,
            enemies: 1,
            unspent_gold: 0,
        };
        let killed_by = async |slug: &str| {
            let dead = LiveGame { respawn: Some(9.0), deaths: 1, ..game.clone() };
            let seen = overlay::Seen { deaths: vec![killer(slug)], ..overlay::Seen::default() };
            state.overlay(&dead, seen).await.unwrap().unwrap().dead.unwrap().killer.unwrap()
        };
        assert_eq!(killed_by("MonkeyKing").await, "Wukong", "named as the catalog names it");
        assert_eq!(killed_by("Unknown").await, "Unknown", "or by its id");
        game.position = None;
        assert_eq!(state.overlay(&game, overlay::Seen::default()).await.unwrap(), None, "no build outside a role");
    }

    #[tokio::test]
    async fn profiles_need_a_riot_id_and_resolve_against_the_patch() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);

        let view = state.profile(Region::Euw1, "Caps#EUW").await.unwrap();

        assert_eq!(view.riot_id.game_name, "Caps");
        assert!(view.matches.iter().all(|m| [ChampionId(62), ChampionId(103)].contains(&m.champion)));
        assert!(matches!(state.profile(Region::Euw1, "Caps").await, Err(Error::InvalidRiotId)));
    }

    #[tokio::test]
    async fn an_unknown_player_is_named_in_the_error() {
        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        let stats_server = wiremock::MockServer::start().await;
        let mut state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        state.profiles = StatsSource::Remote { base_url: stats_server.uri() };

        let err = state.profile(Region::Na1, "Nobody#NA1").await.unwrap_err();

        assert_eq!(err.to_string(), "no player Nobody#NA1 in this region");
        assert!(state.stats(RankFilter::All).await.unwrap().mocked, "stats stay on their own source");
    }

    #[tokio::test]
    async fn imports_the_builds_runes_and_spells_into_the_client() {
        use wiremock::matchers::{method, path};
        use wiremock::{Mock, ResponseTemplate};

        let server = ddragon::tests::fake_ddragon().await;
        ddragon::tests::serve_game_data(&server).await;
        Mock::given(path("/cdn/16.23.1/data/en_US/champion/Ahri.json"))
            .respond_with(ResponseTemplate::new(200).set_body_json(ddragon::tests::ahri_file(4)))
            .mount(&server)
            .await;
        let lcu = wiremock::MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/lol-perks/v1/pages"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!([])))
            .mount(&lcu)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-perks/v1/inventory"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({ "canAddCustomPage": true })))
            .mount(&lcu)
            .await;
        Mock::given(method("POST"))
            .and(path("/lol-perks/v1/pages"))
            .respond_with(ResponseTemplate::new(200))
            .mount(&lcu)
            .await;
        Mock::given(method("PATCH"))
            .and(path("/lol-champ-select/v1/session/my-selection"))
            .respond_with(ResponseTemplate::new(204))
            .mount(&lcu)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-summoner/v1/current-summoner"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({ "summonerId": 40 })))
            .mount(&lcu)
            .await;
        Mock::given(method("GET"))
            .and(path("/lol-item-sets/v1/item-sets/40/sets"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({ "itemSets": [] })))
            .mount(&lcu)
            .await;
        Mock::given(method("PUT"))
            .and(path("/lol-item-sets/v1/item-sets/40/sets"))
            .respond_with(ResponseTemplate::new(201))
            .mount(&lcu)
            .await;
        let state = AppState::new(reqwest::Client::new(), server.uri(), StatsSource::Mock);
        let rest = Rest::new(lcu.uri(), "Basic cmlvdDpwdw==".into()).unwrap();

        state.import_runes(&rest, "Ahri", Role::Middle, RankFilter::All, 1).await.unwrap();
        state.import_spells(&rest, "Ahri", Role::Middle, RankFilter::All, 0).await.unwrap();
        state.import_items(&rest, "Ahri", Role::Middle, RankFilter::All, 2).await.unwrap();
        let missing = state.import_items(&rest, "Ahri", Role::Middle, RankFilter::All, 3).await;
        assert!(matches!(missing, Err(Error::Malformed("no such build"))));

        let build = state.build("Ahri", Role::Middle, RankFilter::All).await.unwrap();
        let requests = lcu.received_requests().await.unwrap();
        let page: serde_json::Value =
            requests.iter().find(|r| r.method.as_str() == "POST").unwrap().body_json().unwrap();
        assert_eq!(page["name"], "Crit: Ahri Mid");
        assert_eq!(page["selectedPerkIds"], serde_json::json!(build.alternatives[0].page.perks), "the chosen build");
        let spells: serde_json::Value =
            requests.iter().find(|r| r.method.as_str() == "PATCH").unwrap().body_json().unwrap();
        assert_eq!(spells, serde_json::json!({ "spell1Id": 4, "spell2Id": 14 }), "Flash and Ignite for mid");
        let sets: serde_json::Value =
            requests.iter().find(|r| r.method.as_str() == "PUT").unwrap().body_json().unwrap();
        let set = &sets["itemSets"][0];
        assert_eq!(
            (&set["title"], &set["associatedChampions"]),
            (&serde_json::json!("Crit: Ahri Mid"), &serde_json::json!([103]))
        );
        let core: Vec<String> = build.alternatives[1].core_items.iter().map(|i| i.id.to_string()).collect();
        let shown: Vec<&str> =
            set["blocks"][1]["items"].as_array().unwrap().iter().map(|i| i["id"].as_str().unwrap()).collect();
        assert_eq!(shown, core);
        assert_eq!(set["blocks"][0]["type"], "Starting items");
    }

    #[test]
    fn webview2_keeps_painting_when_covered_and_takes_arguments_from_the_environment() {
        let always = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,CalculateNativeWinOcclusion \
                      --disable-backgrounding-occluded-windows --disable-renderer-backgrounding \
                      --disable-background-timer-throttling";
        assert_eq!(browser_args(None), always);
        assert_eq!(browser_args(Some("  ")), always);
        assert_eq!(browser_args(Some("--remote-debugging-port=0")), format!("{always} --remote-debugging-port=0"));
    }

    #[test]
    fn errors_reach_the_ui_as_messages() {
        let json = serde_json::to_string(&Error::Malformed("versions.json is empty")).unwrap();
        assert_eq!(json, "\"unexpected data: versions.json is empty\"");
    }

    /// Closes the overlay, then the main window, in an app with the windows over the game hidden,
    /// and hears each close and the app's exit, in order.
    #[test]
    fn closing_the_main_window_quits_and_closing_the_overlay_does_not() {
        let (done, heard) = std::sync::mpsc::channel();
        // The app runs until it exits, which a broken quit never does.
        std::thread::spawn(move || {
            use tauri::test::{mock_builder, mock_context, noop_assets};
            use tauri::{RunEvent, WindowEvent};
            let app = mock_builder().build(mock_context(noop_assets())).unwrap();
            for label in ["main", "overlay-pace", "glow"] {
                let window = tauri::WebviewWindowBuilder::new(&app, label, tauri::WebviewUrl::default());
                window.visible(label == "main").build().unwrap();
            }
            let close = |app: &tauri::AppHandle<_>, label| app.get_webview_window(label).unwrap().close().unwrap();
            let mut seen = Vec::new();
            let _ = app.run_return(move |app, event| {
                let heard = match &event {
                    // A window closed before the app runs goes without a word.
                    RunEvent::Ready => {
                        close(app, "overlay-pace");
                        None
                    }
                    RunEvent::WindowEvent { label, event: WindowEvent::CloseRequested { .. }, .. } => {
                        Some(label.clone())
                    }
                    RunEvent::ExitRequested { .. } => Some("exit".to_owned()),
                    _ => None,
                };
                quit_with_main(app, event);
                let Some(heard) = heard else { return };
                if heard == "overlay-pace" {
                    close(app, "main");
                }
                seen.push(heard);
                if seen.last().is_some_and(|h| h == "exit") {
                    let _ = done.send(seen.clone());
                }
            });
        });

        let heard = heard.recv_timeout(Duration::from_secs(30)).expect("the app kept running");
        assert_eq!(heard, ["overlay-pace", "main", "exit"]);
    }
}
