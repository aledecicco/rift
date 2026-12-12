//! Opens League through the Riot Client, on the player's click. The Riot Client records where it is
//! installed in `RiotClientInstalls.json` under `ProgramData`.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Deserialize;

/// What the Riot Client is asked to start: League, on the live patchline.
pub const LAUNCH_ARGS: [&str; 2] = ["--launch-product=league_of_legends", "--launch-patchline=live"];

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("the Riot Client was not found")]
    NotFound,
    #[error("the Riot Client did not start: {0}")]
    Start(#[from] std::io::Error),
}

#[derive(Deserialize)]
struct Installs {
    rc_live: Option<String>,
    rc_default: Option<String>,
}

/// The Riot Client named by the installs file's text: the live one, else the default. `None` when
/// the text is not an installs file.
#[must_use]
pub fn riot_client(installs: &str) -> Option<PathBuf> {
    let installs: Installs = serde_json::from_str(installs).ok()?;
    installs.rc_live.or(installs.rc_default).map(PathBuf::from)
}

/// Where the Riot Client keeps its installs file.
#[must_use]
pub fn installs_path() -> PathBuf {
    let data = std::env::var_os("ProgramData").map_or_else(|| PathBuf::from(r"C:\ProgramData"), PathBuf::from);
    data.join(r"Riot Games\RiotClientInstalls.json")
}

/// Starts League through the Riot Client the installs file at `installs` names, without waiting
/// for it.
///
/// # Errors
/// [`Error::NotFound`] when the file is missing or names no Riot Client, and [`Error::Start`] when
/// the Riot Client does not start.
pub fn open_league(installs: &Path) -> Result<(), Error> {
    let text = std::fs::read_to_string(installs).map_err(|_| Error::NotFound)?;
    let client = riot_client(&text).ok_or(Error::NotFound)?;
    // League's own shortcut starts the Riot Client in its folder with these arguments.
    let mut start = Command::new(&client);
    if let Some(folder) = client.parent().filter(|folder| folder.is_dir()) {
        start.current_dir(folder);
    }
    start.args(LAUNCH_ARGS).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A player's installs file, as the Riot Client writes it.
    const INSTALLS: &str = r#"{
        "associated_client": {
            "C:/Riot Games/League of Legends/": "C:/Riot Games/Riot Client/RiotClientServices.exe"
        },
        "patchlines": { "KeystoneFoundationLiveWin": "C:/Riot Games/Riot Client/RiotClientServices.exe" },
        "rc_default": "C:/Riot Games/Riot Client/RiotClientServices.exe",
        "rc_live": "C:/Riot Games/Riot Client/RiotClientServices.exe"
    }"#;

    #[test]
    fn reads_the_riot_client_from_the_installs_file() {
        assert_eq!(riot_client(INSTALLS), Some(PathBuf::from("C:/Riot Games/Riot Client/RiotClientServices.exe")));
        assert_eq!(riot_client(r#"{"rc_default": "D:/rc.exe", "rc_live": "E:/rc.exe"}"#), Some("E:/rc.exe".into()));
        assert_eq!(riot_client(r#"{"rc_default": "D:/rc.exe", "rc_live": null}"#), Some("D:/rc.exe".into()));
    }

    #[test]
    fn names_no_riot_client_from_anything_else() {
        for text in ["", "{", "[]", "null", "{}", r#"{"rc_live": 3}"#] {
            assert_eq!(riot_client(text), None, "{text}");
        }
    }

    #[test]
    fn installs_file_is_in_program_data() {
        assert!(installs_path().ends_with(r"Riot Games\RiotClientInstalls.json"));
    }

    #[test]
    fn opens_nothing_without_a_riot_client() {
        let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
        let missing = open_league(&manifest.join("no-such-folder/RiotClientInstalls.json"));
        assert!(matches!(missing, Err(Error::NotFound)), "{missing:?}");
        let not_installs = open_league(&manifest.join("Cargo.toml"));
        assert!(matches!(not_installs, Err(Error::NotFound)), "{not_installs:?}");
    }

    #[test]
    fn says_so_when_the_riot_client_does_not_start() {
        // Names a Riot Client that is not there, so nothing starts.
        let moved = open_league(&Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/launch/moved-client.json"));
        assert!(matches!(moved, Err(Error::Start(_))), "{moved:?}");
    }
}
