//! Where League draws the Q, W, E and R buttons on the player's screen, from the player's own
//! settings, so the skill glow can sit on the button to level next.

use std::path::{Path, PathBuf};

use crit_types::Ability;
use serde::Deserialize;

use crate::overlay::NextSkill;

// Riot's own HUD definition for Summoner's Rift, as CommunityDragon publishes it:
// https://raw.communitydragon.org/latest/game/clientstates/gameplay/ux/lol/playerframe/uibase.cdtb.bin.json
// Each `Player_Frame_Root/PlayerSpells/Ability{0..3}/Ability{n}_BorderAvailable` (League's own frame
// around the button) is a `UiPositionRect` on a 1600 x 1200 layout (`SourceResolutionWidth`,
// `SourceResolutionHeight`), anchored at the bottom centre (`AnchorSingle` [0.5, 1.0]), with no
// `IgnoreGlobalScale`, so the HUD scale setting resizes it.

/// The layout's own size.
const LAYOUT_WIDTH: f64 = 1600.0;
const LAYOUT_HEIGHT: f64 = 1200.0;
/// The point the buttons keep on every screen: the bottom centre.
const ANCHOR: (f64, f64) = (0.5, 1.0);
/// The left edge of the Q, W, E and R buttons' frames on the layout.
const BUTTON_LEFT: [f64; 4] = [544.0, 618.0, 692.0, 766.0];
const BUTTON_TOP: f64 = 1053.0;
const BUTTON_SIZE: f64 = 66.0;

/// The HUD's size at HUD scale 0, against its size at 100. The layout scales with the screen's
/// height (`n × screen height / SourceResolutionHeight × the element's UI scale`, as
/// `github.com/LeagueToolkit/lol-meta-wiki` documents for the same rectangles in
/// `db/docs/IUiTextureDataProvider.yaml`), but the HUD scale slider's own range is not in Riot's
/// data: the slider (`OptionItemSliderFloat`, option 24 in `clientstates/lolcommon.cdtb.bin.json`)
/// carries no bounds, and the multiplier lives in the game's code. The panels whose sliders do
/// carry bounds (`MinimumScale`, `MaximumScale` in the game's class metadata) grow from a minimum
/// to their own drawn size: chat from 0.5, the practice tool from 0.66, the death recap from 0.85.
/// The HUD is assumed to do the same from the middle one until a game on Windows confirms it.
const HUD_SIZE_AT_ZERO: f64 = 0.66;

/// Champions whose ability buttons League draws in a frame of their own, which Riot's
/// `gameplay.bin` loads for them instead of the player frame above
/// (`ViewControllerFilter_Champion`).
const OWN_FRAME: &[&str] = &["Aphelios"];

/// League's game window, which the glow is placed over when Windows can say where it is.
#[cfg(windows)]
const GAME_WINDOW_CLASS: &str = "RiotWindowClass";

/// `[General] WindowMode` in game.cfg.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowMode {
    /// Exclusive fullscreen: the game owns the screen and no window can draw over it.
    Fullscreen,
    Windowed,
    Borderless,
}

impl WindowMode {
    fn parse(value: &str) -> Option<Self> {
        match value {
            "0" => Some(Self::Fullscreen),
            "1" => Some(Self::Windowed),
            "2" => Some(Self::Borderless),
            _ => None,
        }
    }
}

/// What League's settings say about its screen and HUD. Any of them may be missing.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Settings {
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub mode: Option<WindowMode>,
    /// The HUD scale slider, from 0 to 1 (0 to 100 in the game's options).
    pub hud_scale: Option<f64>,
}

impl Settings {
    /// The settings in `dir`, League's `Config` folder, from its two copies of them: game.cfg and
    /// `PersistedSettings.json`. The one written last is read first, so a setting changed in a
    /// running game is followed whichever file the game writes it to, and the other gives what
    /// that one lacks. Written at the same moment, game.cfg comes first. Missing or unreadable
    /// files give nothing.
    pub async fn read(dir: &Path) -> Self {
        let read = |name: &'static str| async move {
            let path = dir.join(name);
            let written = tokio::fs::metadata(&path).await.and_then(|m| m.modified()).ok();
            (written, tokio::fs::read_to_string(path).await)
        };
        let (cfg_at, cfg) = read("game.cfg").await;
        let (persisted_at, persisted) = read("PersistedSettings.json").await;
        let cfg = cfg.map_or_default(|text| Self::from_cfg(&text));
        let persisted = persisted.map_or_default(|text| Self::from_persisted(&text));
        if persisted_at > cfg_at { persisted.or(cfg) } else { cfg.or(persisted) }
    }

    /// From game.cfg: `[Section]` headers over `Key=Value` lines.
    fn from_cfg(text: &str) -> Self {
        let mut section = "";
        let mut entries = Vec::new();
        for line in text.lines().map(|line| line.trim().trim_start_matches('\u{feff}')) {
            if let Some(name) = line.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')) {
                section = name.trim();
            } else if let Some((key, value)) = line.split_once('=') {
                entries.push((section, key.trim(), value));
            }
        }
        Self::from_entries(entries)
    }

    /// From `PersistedSettings.json`: game.cfg's sections and keys as JSON, under the file named
    /// `Game.cfg`. Anything unreadable gives nothing.
    fn from_persisted(text: &str) -> Self {
        let Ok(persisted) = serde_json::from_str::<Persisted>(text) else { return Self::default() };
        let game = persisted.files.iter().filter(|file| file.name.eq_ignore_ascii_case("game.cfg"));
        Self::from_entries(game.flat_map(|file| {
            file.sections.iter().flat_map(|section| {
                section
                    .settings
                    .iter()
                    .filter_map(|setting| Some((section.name.as_str(), setting.name.as_str(), setting.value.as_str()?)))
            })
        }))
    }

    /// Keeps the keys Crit reads from `(section, key, value)` entries. A value League would not
    /// write is left out.
    fn from_entries<'a>(entries: impl IntoIterator<Item = (&'a str, &'a str, &'a str)>) -> Self {
        let mut settings = Self::default();
        for (section, key, value) in entries {
            let value = value.trim();
            let size = || value.parse::<u32>().ok().filter(|&n| n > 0);
            match (section.to_ascii_lowercase().as_str(), key.to_ascii_lowercase().as_str()) {
                ("general", "width") => settings.width = size(),
                ("general", "height") => settings.height = size(),
                ("general", "windowmode") => settings.mode = WindowMode::parse(value),
                ("hud", "globalscale") => {
                    settings.hud_scale = value.parse::<f64>().ok().filter(|s| s.is_finite()).map(|s| s.clamp(0.0, 1.0));
                }
                _ => {}
            }
        }
        settings
    }

    /// Each setting from `self`, else from `other`.
    fn or(self, other: Self) -> Self {
        Self {
            width: self.width.or(other.width),
            height: self.height.or(other.height),
            mode: self.mode.or(other.mode),
            hud_scale: self.hud_scale.or(other.hud_scale),
        }
    }

    /// Where the game draws when Windows cannot say: a borderless game covers `monitor` at its
    /// resolution. A window could be anywhere.
    fn area(&self, monitor: Option<Rect>) -> Option<Rect> {
        let monitor = monitor.filter(|_| self.mode == Some(WindowMode::Borderless))?;
        Some(Rect { width: self.width?, height: self.height?, ..monitor })
    }
}

#[derive(Debug, Deserialize)]
struct Persisted {
    #[serde(default)]
    files: Vec<PersistedFile>,
}

#[derive(Debug, Deserialize)]
struct PersistedFile {
    name: String,
    #[serde(default)]
    sections: Vec<PersistedSection>,
}

#[derive(Debug, Deserialize)]
struct PersistedSection {
    name: String,
    #[serde(default)]
    settings: Vec<PersistedSetting>,
}

#[derive(Debug, Deserialize)]
struct PersistedSetting {
    name: String,
    /// The client writes values as strings; anything else is not read.
    value: serde_json::Value,
}

/// League's `Config` folder, beside the client's lockfile in the install folder.
pub fn config_dir(lockfile: &Path) -> PathBuf {
    lockfile.parent().unwrap_or(Path::new("")).join("Config")
}

/// A rectangle on screen, in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// Rounds a layout position to a whole pixel.
#[expect(clippy::cast_possible_truncation, reason = "screen coordinates are far inside i32")]
fn px(value: f64) -> i32 {
    value.round() as i32
}

/// The frame of `ability`'s button when the game draws in `area` at HUD scale `hud_scale` (0 to 1).
pub fn button(ability: Ability, area: Rect, hud_scale: f64) -> Rect {
    let hud_size = HUD_SIZE_AT_ZERO + (1.0 - HUD_SIZE_AT_ZERO) * hud_scale;
    let scale = f64::from(area.height) / LAYOUT_HEIGHT * hud_size;
    let anchor_x = f64::from(area.x) + f64::from(area.width) * ANCHOR.0;
    let anchor_y = f64::from(area.y) + f64::from(area.height) * ANCHOR.1;
    let size = px(BUTTON_SIZE * scale).unsigned_abs();
    Rect {
        x: px(anchor_x + (BUTTON_LEFT[ability as usize] - LAYOUT_WIDTH * ANCHOR.0) * scale),
        y: px(anchor_y + (BUTTON_TOP - LAYOUT_HEIGHT * ANCHOR.1) * scale),
        width: size,
        height: size,
    }
}

/// The glow's window: `button` grown by a quarter of its size on each side, room for the ring's
/// soft edge. The page draws the ring a sixth of the way in, on the button's frame (`.glow` in
/// styles.css).
fn around(button: Rect) -> Rect {
    let margin = button.width / 4;
    Rect {
        x: button.x - margin.cast_signed(),
        y: button.y - margin.cast_signed(),
        width: button.width + 2 * margin,
        height: button.height + 2 * margin,
    }
}

/// Where the glow's window goes: around the button of the skill a point is waiting for, on the
/// game in `config`'s settings, drawn in `client` (the game window's drawing area, when Windows
/// can say) or else across `monitor`. `None` hides it: no point waiting, a champion with a frame
/// of its own, an exclusive fullscreen game that no window can draw over, or settings that do not
/// place the button. The settings are read only while a point waits, and read again each time, so
/// a HUD scale changed mid-game is followed.
pub async fn glow(
    skill: Option<NextSkill>,
    champion: &str,
    config: &Path,
    client: impl FnOnce() -> Option<Rect>,
    monitor: impl FnOnce() -> Option<Rect>,
) -> Option<Rect> {
    let ability = skill.filter(|skill| skill.now)?.ability;
    if OWN_FRAME.contains(&champion) {
        return None;
    }
    let settings = Settings::read(config).await;
    if settings.mode == Some(WindowMode::Fullscreen) {
        return None;
    }
    let window = client();
    let area = window.or_else(|| settings.area(monitor()))?;
    let at = around(button(ability, area, settings.hud_scale?));
    note(&reading(&settings, area, window.is_some()));
    Some(at)
}

/// What placed the glow, for the log: the HUD scale and window mode read from League's settings,
/// and the area the game draws in with where it came from. No name and nothing from the game.
fn reading(settings: &Settings, area: Rect, from_window: bool) -> String {
    format!(
        "skill glow placed from HUD scale {:?}, {:?}, game area {}x{} at {},{} ({})",
        settings.hud_scale,
        settings.mode,
        area.width,
        area.height,
        area.x,
        area.y,
        if from_window { "the game's window" } else { "League's settings" }
    )
}

/// Logs `reading` when it differs from the last one logged: once a game, and again when the
/// player changes the HUD scale, the resolution or the window.
fn note(reading: &str) {
    static LAST: std::sync::Mutex<String> = std::sync::Mutex::new(String::new());
    let mut last = LAST.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    if *last != reading {
        tracing::info!("{reading}");
        reading.clone_into(&mut last);
    }
}

/// The game window's drawing area on screen, while it is open and not minimised.
#[cfg(windows)]
#[must_use]
pub fn client_rect() -> Option<Rect> {
    use winsafe::{AtomStr, HWND, POINT};
    let window = HWND::FindWindow(Some(AtomStr::from_str(GAME_WINDOW_CLASS)), None).ok()??;
    if window.IsIconic() {
        return None;
    }
    let size = window.GetClientRect().ok()?;
    let origin = window.ClientToScreen(POINT { x: 0, y: 0 }).ok()?;
    let (width, height) = (u32::try_from(size.right).ok()?, u32::try_from(size.bottom).ok()?);
    (width > 0 && height > 0).then_some(Rect { x: origin.x, y: origin.y, width, height })
}

/// League runs only on Windows; elsewhere there is no game window.
#[cfg(not(windows))]
#[must_use]
pub fn client_rect() -> Option<Rect> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    use Ability::{E, Q, R, W};

    fn fixtures(name: &str) -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/hud").join(name)
    }

    const fn rect(x: i32, y: i32, width: u32, height: u32) -> Rect {
        Rect { x, y, width, height }
    }

    #[tokio::test]
    async fn reads_the_screen_and_hud_scale_from_game_cfg() {
        let settings = Settings::read(&fixtures("borderless")).await;
        assert_eq!(
            settings,
            Settings {
                width: Some(2560),
                height: Some(1440),
                mode: Some(WindowMode::Borderless),
                hud_scale: Some(0.45)
            }
        );
        let fullscreen = Settings::read(&fixtures("fullscreen")).await;
        assert_eq!((fullscreen.mode, fullscreen.hud_scale), (Some(WindowMode::Fullscreen), Some(0.0)));
        assert_eq!(Settings::read(&fixtures("windowed")).await.mode, Some(WindowMode::Windowed));
    }

    #[tokio::test]
    async fn takes_what_game_cfg_lacks_from_the_clients_persisted_settings() {
        // This game.cfg has no [HUD] section; PersistedSettings.json has one, and no screen size.
        let settings = Settings::read(&fixtures("persisted")).await;
        assert_eq!(
            settings,
            Settings {
                width: Some(1920),
                height: Some(1080),
                mode: Some(WindowMode::Borderless),
                hud_scale: Some(0.3)
            }
        );
    }

    #[test]
    fn the_log_says_what_placed_the_glow() {
        let settings = Settings { hud_scale: Some(0.45), mode: Some(WindowMode::Borderless), ..Settings::default() };
        assert_eq!(
            reading(&settings, rect(0, 0, 2560, 1440), true),
            "skill glow placed from HUD scale Some(0.45), Some(Borderless), game area 2560x1440 at 0,0 (the game's window)"
        );
        assert!(reading(&settings, rect(0, 0, 2560, 1440), false).ends_with("(League's settings)"));
    }

    #[tokio::test]
    async fn where_both_files_have_a_value_the_one_written_last_is_read() {
        // The borderless fixture's game.cfg says 0.45; the client's copy here says 0.9.
        let dir = tempfile::tempdir().unwrap();
        std::fs::copy(fixtures("borderless").join("game.cfg"), dir.path().join("game.cfg")).unwrap();
        let hud = r#"{ "name": "HUD", "settings": [{ "name": "GlobalScale", "value": "0.9000" }] }"#;
        let persisted = format!(r#"{{ "files": [{{ "name": "Game.cfg", "sections": [{hud}] }}] }}"#);
        std::fs::write(dir.path().join("PersistedSettings.json"), persisted).unwrap();
        let written = |name: &str, seconds: u64| {
            let at = std::time::UNIX_EPOCH + std::time::Duration::from_secs(seconds);
            std::fs::File::options().write(true).open(dir.path().join(name)).unwrap().set_modified(at).unwrap();
        };
        written("game.cfg", 2_000);
        written("PersistedSettings.json", 1_000);
        assert_eq!(Settings::read(dir.path()).await.hud_scale, Some(0.45));

        // The HUD scale changed in a running game, written to the other file.
        written("PersistedSettings.json", 3_000);
        let settings = Settings::read(dir.path()).await;
        assert_eq!(settings.hud_scale, Some(0.9));
        assert_eq!(settings.height, Some(1440), "what the newer file lacks still comes from the older");

        written("game.cfg", 3_000);
        assert_eq!(Settings::read(dir.path()).await.hud_scale, Some(0.45), "written together, game.cfg");
    }

    #[tokio::test]
    async fn missing_or_garbled_settings_give_nothing() {
        assert_eq!(Settings::read(&fixtures("no-such-folder")).await, Settings::default());
        assert_eq!(Settings::from_persisted("not json"), Settings::default());
        assert_eq!(Settings::from_persisted(r#"{"files": [{"name": "Input.ini"}]}"#), Settings::default());
        let cfg = Settings::from_cfg("[General]\nWidth=wide\nHeight=0\nWindowMode=7\n[HUD]\nGlobalScale=NaN\n");
        assert_eq!(cfg, Settings::default());
        let numbers = r#"{"files": [{"name": "game.cfg", "sections": [{"name": "HUD",
            "settings": [{"name": "GlobalScale", "value": 0.5}]}]}]}"#;
        assert_eq!(Settings::from_persisted(numbers).hud_scale, None, "the client writes strings");
    }

    #[test]
    fn reads_keys_however_they_are_spaced_or_cased_and_keeps_the_scale_in_range() {
        let cfg = Settings::from_cfg(
            "\u{feff}[ general ]\r\n  width = 1280 \r\nHEIGHT=1024\r\n[hud]\r\nGlobalScale=1.25\r\n",
        );
        assert_eq!((cfg.width, cfg.height, cfg.hud_scale), (Some(1280), Some(1024), Some(1.0)));
        assert_eq!(Settings::from_cfg("[HUD]\nGlobalScale=-0.5").hud_scale, Some(0.0));
        assert_eq!(Settings::from_cfg("Width=1920").width, None, "outside [General]");
    }

    #[test]
    fn the_config_folder_is_beside_the_lockfile() {
        let lockfile = Path::new("C:/Riot Games/League of Legends/lockfile");
        assert_eq!(config_dir(lockfile), Path::new("C:/Riot Games/League of Legends/Config"));
    }

    #[test]
    fn on_the_layouts_own_screen_at_full_hud_scale_the_buttons_sit_where_riot_draws_them() {
        let screen = rect(0, 0, 1600, 1200);
        assert_eq!(button(Q, screen, 1.0), rect(544, 1053, 66, 66));
        assert_eq!(button(W, screen, 1.0), rect(618, 1053, 66, 66));
        assert_eq!(button(E, screen, 1.0), rect(692, 1053, 66, 66));
        assert_eq!(button(R, screen, 1.0), rect(766, 1053, 66, 66));
    }

    #[test]
    fn buttons_scale_with_the_screens_height_and_keep_to_its_bottom_centre() {
        // 1080 / 1200 = 0.9: Q's frame starts 256 × 0.9 left of the centre, 147 × 0.9 above the bottom.
        assert_eq!(button(Q, rect(0, 0, 1920, 1080), 1.0), rect(730, 948, 59, 59));
        assert_eq!(button(R, rect(0, 0, 1920, 1080), 1.0), rect(929, 948, 59, 59));
        // An ultrawide screen of the same height only moves the centre.
        assert_eq!(button(Q, rect(0, 0, 2560, 1080), 1.0), rect(1050, 948, 59, 59));
        // 4K: 1.8 times the layout.
        assert_eq!(button(E, rect(0, 0, 3840, 2160), 1.0), rect(1726, 1895, 119, 119));
        // A game on a second monitor, right of the first.
        assert_eq!(button(Q, rect(1920, 0, 1920, 1080), 1.0), rect(2650, 948, 59, 59));
    }

    #[test]
    fn a_smaller_hud_scale_shrinks_the_buttons_towards_the_bottom_centre() {
        let screen = rect(0, 0, 1920, 1080);
        // HUD scale 0: 0.9 × 0.66 = 0.594 of the layout.
        assert_eq!(button(Q, screen, 0.0), rect(808, 993, 39, 39));
        // HUD scale 50: 0.9 × 0.83 = 0.747.
        assert_eq!(button(Q, screen, 0.5), rect(769, 970, 49, 49));
        let sizes: Vec<u32> = [0.0, 0.25, 0.5, 0.75, 1.0].map(|s| button(W, screen, s).width).to_vec();
        assert!(sizes.is_sorted() && sizes[0] < sizes[4], "{sizes:?}");
    }

    #[test]
    fn the_four_buttons_sit_side_by_side_and_inside_the_screen_at_every_size() {
        let screens = [rect(0, 0, 1280, 720), rect(0, 0, 1920, 1080), rect(0, 0, 2560, 1440), rect(0, 0, 1280, 1024)];
        for screen in screens {
            for scale in [0.0, 0.5, 1.0] {
                let row = [Q, W, E, R].map(|a| button(a, screen, scale));
                for pair in row.windows(2) {
                    assert!(pair[0].x + pair[0].width.cast_signed() <= pair[1].x, "{screen:?} {scale}: {pair:?}");
                    assert_eq!(pair[0].y, pair[1].y);
                }
                let bottom = row[0].y + row[0].height.cast_signed();
                assert!(row[0].x > 0 && bottom < screen.height.cast_signed(), "{screen:?} {scale}");
            }
        }
    }

    const fn waiting(ability: Ability) -> NextSkill {
        NextSkill { ability, now: true }
    }

    async fn glow_on(folder: &str, skill: Option<NextSkill>, client: Option<Rect>) -> Option<Rect> {
        glow(skill, "Ahri", &fixtures(folder), || client, || Some(rect(0, 0, 2560, 1440))).await
    }

    #[tokio::test]
    async fn glows_around_the_button_of_the_skill_a_point_waits_for() {
        // Borderless 2560 x 1440 at HUD scale 45: the button is 66 × 1.2 × 0.813 = 64 pixels.
        let shown = glow_on("borderless", Some(waiting(W)), None).await.unwrap();
        assert_eq!(button(W, rect(0, 0, 2560, 1440), 0.45), rect(1102, 1297, 64, 64));
        assert_eq!(shown, rect(1086, 1281, 96, 96), "a quarter of the button around it");

        assert_eq!(glow_on("borderless", Some(NextSkill { ability: W, now: false }), None).await, None, "no point yet");
        assert_eq!(glow_on("borderless", None, None).await, None, "the build's order is done");
    }

    #[tokio::test]
    async fn the_game_windows_own_area_wins_over_the_settings() {
        // A 1600 x 900 window at (100, 50), whatever game.cfg says.
        let client = rect(100, 50, 1600, 900);
        let shown = glow_on("windowed", Some(waiting(Q)), Some(client)).await.unwrap();
        assert_eq!(shown, around(button(Q, client, 0.6)));
        assert!(shown.x > 100 && shown.y + shown.height.cast_signed() < 950);
    }

    #[tokio::test]
    async fn no_glow_where_it_cannot_land_on_the_button() {
        let client = Some(rect(0, 0, 1920, 1080));
        assert_eq!(glow_on("fullscreen", Some(waiting(Q)), client).await, None, "exclusive fullscreen");
        assert_eq!(glow_on("windowed", Some(waiting(Q)), None).await, None, "a window Windows cannot place");
        assert_eq!(glow_on("no-such-folder", Some(waiting(Q)), client).await, None, "no HUD scale");
        let aphelios = glow(Some(waiting(Q)), "Aphelios", &fixtures("borderless"), || client, || None).await;
        assert_eq!(aphelios, None, "a frame of his own");
        let no_monitor = glow(Some(waiting(Q)), "Ahri", &fixtures("borderless"), || None, || None).await;
        assert_eq!(no_monitor, None);
    }

    #[cfg(not(windows))]
    #[test]
    fn no_game_window_off_windows() {
        assert_eq!(client_rect(), None);
    }
}
