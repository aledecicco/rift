//! Reads every champion's abilities for a patch the way Crit does, and says how many it could
//! work out. Run it when a patch lands, or let the scheduled workflow do it: Riot changes its
//! files without notice, and this is where a change in their shape shows first.
//!
//! `cargo run -p kit-survey` surveys the newest patch; `cargo run -p kit-survey -- 16.24` one
//! patch. It fails when fewer than `MIN_READ` of the abilities whose tooltip states damage are
//! worked out, or when more than `MAX_UNREAD` champions' files cannot be read at all.

#![expect(clippy::print_stdout, reason = "a command line tool: its report is its output")]

use std::collections::BTreeMap;
use std::process::ExitCode;

use crit_model::kit::{Caster, Kit};
use crit_model::{Base, Stats};
use futures_util::{StreamExt, stream};
use serde::Deserialize;
use serde_json::Value;

const DDRAGON: &str = "https://ddragon.leagueoflegends.com";
const CDRAGON: &str = "https://raw.communitydragon.org";
/// Files read at once.
const AT_ONCE: usize = 12;
/// The share of abilities whose tooltip states damage that must be worked out.
const MIN_READ: f64 = 0.8;
/// Champions whose files may fail to read before the survey fails: a new champion's can lag.
const MAX_UNREAD: usize = 3;
/// Damage from one hit outside this range at level 16 with a full build is worth a look.
const USUAL: std::ops::RangeInclusive<f64> = 30.0..=2_000.0;
const DAMAGE_TAGS: [&str; 3] = ["<physicalDamage>", "<magicDamage>", "<trueDamage>"];

#[derive(Deserialize)]
struct ChampionFile {
    data: BTreeMap<String, Champion>,
}

#[derive(Deserialize)]
struct Champion {
    stats: Base,
    spells: Vec<Spell>,
}

#[derive(Deserialize)]
struct Spell {
    #[serde(default)]
    tooltip: String,
    #[serde(default)]
    cooldown: Vec<f64>,
    maxrank: u8,
}

/// What the survey found for one champion.
struct Found {
    /// Abilities whose tooltip states damage, and how many of them were worked out.
    stated: usize,
    read: usize,
    /// One line an ability worth a look.
    notes: Vec<String>,
}

fn survey(champion: &Champion, file: &Value) -> Option<Found> {
    let tooltips: Vec<String> = champion.spells.iter().map(|s| s.tooltip.clone()).collect();
    let cooldowns: Vec<Vec<f64>> = champion.spells.iter().map(|s| s.cooldown.clone()).collect();
    let kit = Kit::read(file, &tooltips)?.with_cooldowns(&cooldowns);
    // Level 16 with a few items' worth of each stat, so every kind of scaling shows.
    let base = champion.stats.at(16);
    let items = Stats { attack_damage: 150.0, ability_power: 300.0, health: 1_000.0, armor: 60.0, ..Stats::default() };
    let total = base + items;
    let mut found = Found { stated: 0, read: 0, notes: Vec::new() };
    for (slot, (ability, spell)) in kit.abilities.iter().zip(&champion.spells).enumerate() {
        let key = ["Q", "W", "E", "R"][slot];
        if !DAMAGE_TAGS.iter().any(|tag| spell.tooltip.contains(tag)) {
            continue;
        }
        found.stated += 1;
        let caster = Caster { rank: spell.maxrank, level: 16, base: &base, total: &total };
        match ability.damage(&caster) {
            Some((_, damage)) => {
                found.read += 1;
                if !USUAL.contains(&damage) {
                    found.notes.push(format!("{key} deals {damage:.0}"));
                }
            }
            None => found.notes.push(format!("{key} not worked out")),
        }
    }
    Some(found)
}

async fn run(patch: Option<String>) -> Result<bool, reqwest::Error> {
    let http = reqwest::Client::new();
    let versions: Vec<String> = http.get(format!("{DDRAGON}/api/versions.json")).send().await?.json().await?;
    let version = match &patch {
        Some(patch) => versions.iter().find(|v| v.starts_with(&format!("{patch}."))),
        None => versions.first(),
    };
    let Some(version) = version else {
        eprintln!("Data Dragon has no such patch");
        return Ok(false);
    };
    let folder = version.rsplit_once('.').map_or(version.as_str(), |(patch, _)| patch);
    println!("Patch {folder} (Data Dragon {version})");
    let file: ChampionFile = http
        .get(format!("{DDRAGON}/cdn/{version}/data/en_US/championFull.json"))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let jobs: Vec<_> = file
        .data
        .iter()
        .map(|(slug, champion)| {
            let http = &http;
            async move {
                let name = slug.to_lowercase();
                // The patch's own files; `latest` while CommunityDragon has not unpacked it, as the app does.
                for from in [folder, "latest"] {
                    let url = format!("{CDRAGON}/{from}/game/data/characters/{name}/{name}.bin.json");
                    let Ok(response) = http.get(url).send().await.and_then(reqwest::Response::error_for_status) else {
                        continue;
                    };
                    if let Ok(value) = response.json::<Value>().await {
                        return (slug, survey(champion, &value));
                    }
                }
                (slug, None)
            }
        })
        .collect();
    let mut results: Vec<_> = stream::iter(jobs).buffer_unordered(AT_ONCE).collect().await;
    results.sort_by_key(|(slug, _)| *slug);

    let (mut stated, mut read, mut unread) = (0, 0, Vec::new());
    for (slug, found) in &results {
        match found {
            Some(found) => {
                stated += found.stated;
                read += found.read;
                if !found.notes.is_empty() {
                    println!("{slug}: {}", found.notes.join(", "));
                }
            }
            None => unread.push(slug.as_str()),
        }
    }
    #[expect(clippy::cast_precision_loss, reason = "a few hundred abilities")]
    let share = if stated == 0 { 0.0 } else { read as f64 / stated as f64 };
    println!("\n{} champions, {} unread: {}", results.len(), unread.len(), unread.join(", "));
    println!("{read} of {stated} abilities that state damage worked out ({:.0}%)", share * 100.0);
    let passed = share >= MIN_READ && unread.len() <= MAX_UNREAD && stated > 0;
    if !passed {
        eprintln!("below what Crit needs: at least {:.0}% worked out, at most {MAX_UNREAD} unread", MIN_READ * 100.0);
    }
    Ok(passed)
}

#[tokio::main]
async fn main() -> ExitCode {
    match run(std::env::args().nth(1)).await {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::FAILURE,
        Err(err) => {
            eprintln!("could not read Riot's files: {err}");
            ExitCode::FAILURE
        }
    }
}
