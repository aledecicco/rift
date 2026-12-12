//! Turns on the game's Replay API, which League ships off. Riot's docs enable it with
//! `EnableReplayApi=1` under `[General]` in the game's `Config/game.cfg`
//! (<https://developer.riotgames.com/docs/lol#game-client-api_replay-api>), as Riot's own League
//! Director does. Crit writes it only on the player's click to watch or film a replay, while no
//! game runs, and leaves every other line of the file as it was.

use std::path::Path;

const SECTION: &str = "General";
const KEY: &str = "EnableReplayApi";

/// `text` with the Replay API on, or `None` when it already is. Every other line keeps its bytes
/// and its place: an `EnableReplayApi` line under `[General]` is set to 1, else one is added just
/// below the `[General]` header, else a `[General]` section holding it is added at the end.
#[must_use]
pub fn with_replay_api(text: &str) -> Option<String> {
    let newline = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let on = format!("{KEY}=1");
    let mut lines: Vec<String> = text.split_inclusive('\n').map(str::to_owned).collect();
    let (mut header, mut found, mut changed) = (None, false, false);
    let mut in_general = false;
    for (i, line) in lines.iter_mut().enumerate() {
        let content = line.trim_end_matches(['\r', '\n']);
        let trimmed = content.trim().trim_start_matches('\u{feff}');
        if let Some(name) = trimmed.strip_prefix('[').and_then(|rest| rest.strip_suffix(']')) {
            in_general = name.trim().eq_ignore_ascii_case(SECTION);
            header = header.or(in_general.then_some(i));
            continue;
        }
        let Some((key, value)) = trimmed.split_once('=') else { continue };
        if !in_general || !key.trim().eq_ignore_ascii_case(KEY) {
            continue;
        }
        found = true;
        if value.trim() != "1" {
            let ending = &line[content.len()..];
            *line = format!("{on}{ending}");
            changed = true;
        }
    }
    if found {
        return changed.then(|| lines.concat());
    }
    let (after, added) = match header {
        Some(i) => (i, format!("{on}{newline}")),
        None => (lines.len().saturating_sub(1), format!("[{SECTION}]{newline}{on}{newline}")),
    };
    if let Some(line) = lines.get_mut(after).filter(|line| !line.ends_with('\n')) {
        line.push_str(newline);
    }
    lines.insert((after + 1).min(lines.len()), added);
    Some(lines.concat())
}

/// Turns the Replay API on in the `game.cfg` in `config_dir`, League's `Config` folder, creating
/// the file when the game has not written one yet. Writes only when the API is off, and then
/// whole, through a temporary file, so the game never reads half of it.
///
/// # Errors
/// When the file cannot be read, is not text, or cannot be written, as when it is read-only.
pub async fn enable_replay_api(config_dir: &Path) -> std::io::Result<()> {
    let path = config_dir.join("game.cfg");
    let text = match tokio::fs::read(&path).await {
        Ok(bytes) => String::from_utf8(bytes).map_err(std::io::Error::other)?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
        Err(e) => return Err(e),
    };
    let Some(enabled) = with_replay_api(&text) else { return Ok(()) };
    let partial = path.with_extension("cfg.partial");
    tokio::fs::write(&partial, enabled).await?;
    let renamed = tokio::fs::rename(&partial, &path).await;
    if renamed.is_err() {
        let _ = tokio::fs::remove_file(&partial).await;
    }
    renamed
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A game.cfg as League writes it: CRLF line endings, `[General]` first, other sections after.
    const CFG: &str = "[General]\r\nWidth=1920\r\nHeight=1080\r\nWindowMode=2\r\n\r\n[HUD]\r\nGlobalScale=0.5000\r\n\
                       \r\n[Replay]\r\nEnableReplayApi=0\r\n";

    #[test]
    fn adds_the_key_under_general_and_keeps_every_other_line() {
        let enabled = with_replay_api(CFG).unwrap();
        assert_eq!(
            enabled,
            "[General]\r\nEnableReplayApi=1\r\nWidth=1920\r\nHeight=1080\r\nWindowMode=2\r\n\r\n[HUD]\r\n\
             GlobalScale=0.5000\r\n\r\n[Replay]\r\nEnableReplayApi=0\r\n",
            "the same key in another section is not the game's"
        );
        let without: Vec<&str> =
            enabled.split_inclusive('\n').filter(|l| !l.starts_with("EnableReplayApi=1")).collect();
        assert_eq!(without.concat(), CFG, "nothing else moved or changed");
    }

    #[test]
    fn turns_a_key_that_is_off_on_in_its_place() {
        let off = "[General]\r\nWidth=1920\r\n enablereplayapi = 0\r\nHeight=1080\r\n[HUD]\r\nGlobalScale=1\r\n";
        assert_eq!(
            with_replay_api(off).unwrap(),
            "[General]\r\nWidth=1920\r\nEnableReplayApi=1\r\nHeight=1080\r\n[HUD]\r\nGlobalScale=1\r\n"
        );
    }

    #[test]
    fn leaves_a_file_with_the_api_on_untouched() {
        let on = "[General]\nWidth=1920\nEnableReplayApi = 1\n";
        assert_eq!(with_replay_api(on), None);
        let enabled = with_replay_api(CFG).unwrap();
        assert_eq!(with_replay_api(&enabled), None, "a second click changes nothing");
    }

    #[test]
    fn adds_a_general_section_when_there_is_none() {
        assert_eq!(
            with_replay_api("[HUD]\r\nGlobalScale=0.5\r\n").unwrap(),
            "[HUD]\r\nGlobalScale=0.5\r\n[General]\r\nEnableReplayApi=1\r\n"
        );
        assert_eq!(
            with_replay_api("[HUD]\nGlobalScale=0.5").unwrap(),
            "[HUD]\nGlobalScale=0.5\n[General]\nEnableReplayApi=1\n"
        );
        assert_eq!(with_replay_api("").unwrap(), "[General]\nEnableReplayApi=1\n");
    }

    #[test]
    fn finds_general_however_it_is_cased_spaced_or_marked() {
        assert_eq!(
            with_replay_api("\u{feff}[ general ]\nWidth=1920").unwrap(),
            "\u{feff}[ general ]\nEnableReplayApi=1\nWidth=1920"
        );
        assert_eq!(with_replay_api("[General]").unwrap(), "[General]\nEnableReplayApi=1\n");
    }

    #[tokio::test]
    async fn writes_the_file_only_when_the_api_is_off() {
        let dir = std::env::temp_dir().join(format!("crit-game-cfg-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("game.cfg");

        enable_replay_api(&dir).await.unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "[General]\nEnableReplayApi=1\n", "created");

        std::fs::write(&path, CFG).unwrap();
        enable_replay_api(&dir).await.unwrap();
        assert_eq!(Some(std::fs::read_to_string(&path).unwrap()), with_replay_api(CFG));
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1, "no temporary file left");

        // Windows refuses to replace a read-only file, so this passes there only if nothing is written.
        let mut permissions = std::fs::metadata(&path).unwrap().permissions();
        permissions.set_readonly(true);
        std::fs::set_permissions(&path, permissions.clone()).unwrap();
        enable_replay_api(&dir).await.unwrap();
        #[expect(clippy::permissions_set_readonly_false, reason = "the test's own file, made writable to clean up")]
        permissions.set_readonly(false);
        std::fs::set_permissions(&path, permissions).unwrap();

        std::fs::write(&path, [0xff, 0xfe, 0x00]).unwrap();
        assert!(enable_replay_api(&dir).await.is_err(), "not text: left alone");
        assert!(enable_replay_api(&dir.join("missing")).await.is_err(), "no Config folder");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
