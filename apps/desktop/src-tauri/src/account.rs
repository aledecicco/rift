//! The player's Crit session after signing in with Riot, kept on disk so they stay signed in.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crit_types::{Account, Session};

#[derive(Debug)]
pub struct Accounts {
    path: PathBuf,
    session: Mutex<Option<Session>>,
}

impl Accounts {
    /// The session saved at `path`, if any. An unreadable file reads as signed out.
    pub fn open(path: PathBuf) -> Self {
        let session = std::fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok());
        Self { path, session: Mutex::new(session) }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Session>> {
        self.session.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    pub fn account(&self) -> Option<Account> {
        self.lock().as_ref().map(|s| s.account.clone())
    }

    pub fn token(&self) -> Option<String> {
        self.lock().as_ref().map(|s| s.token.clone())
    }

    /// Signs in, on disk too.
    ///
    /// # Errors
    /// When the file cannot be written.
    pub fn save(&self, session: Session) -> std::io::Result<()> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(&self.path, serde_json::to_vec(&session)?)?;
        *self.lock() = Some(session);
        Ok(())
    }

    /// Signs out, on disk too.
    ///
    /// # Errors
    /// When the file exists and cannot be removed.
    pub fn clear(&self) -> std::io::Result<()> {
        *self.lock() = None;
        match std::fs::remove_file(&self.path) {
            Err(err) if err.kind() != std::io::ErrorKind::NotFound => Err(err),
            _ => Ok(()),
        }
    }
}

pub fn account_path(data_dir: &Path) -> PathBuf {
    data_dir.join("account.json")
}

#[cfg(test)]
mod tests {
    use crit_types::RiotId;

    use super::*;

    #[test]
    fn keeps_the_session_across_restarts_until_sign_out() {
        let dir = std::env::temp_dir().join(format!("crit-account-{}", std::process::id()));
        let path = account_path(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        let accounts = Accounts::open(path.clone());
        assert_eq!((accounts.account(), accounts.token()), (None, None));

        let account =
            Account { puuid: "p".into(), riot_id: RiotId { game_name: "Caps".into(), tag_line: "EUW".into() } };
        accounts.save(Session { token: "t".into(), account: account.clone() }).unwrap();
        let reopened = Accounts::open(path.clone());
        assert_eq!((reopened.account(), reopened.token()), (Some(account), Some("t".into())));

        reopened.clear().unwrap();
        reopened.clear().unwrap();
        assert_eq!(Accounts::open(path.clone()).account(), None);

        std::fs::write(&path, "not json").unwrap();
        assert_eq!(Accounts::open(path).account(), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
