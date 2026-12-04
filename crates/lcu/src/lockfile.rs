//! The client writes `lockfile` into its install folder while it runs:
//! `LeagueClient:<pid>:<port>:<password>:<protocol>`.

use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lockfile {
    pub port: u16,
    pub password: String,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum LockfileError {
    #[error("lockfile has {0} fields, expected 5")]
    FieldCount(usize),
    #[error("lockfile port is not a number")]
    Port,
}

impl Lockfile {
    /// # Errors
    /// When the contents are not five `:`-separated fields with a numeric port.
    pub fn parse(contents: &str) -> Result<Self, LockfileError> {
        let fields: Vec<&str> = contents.trim().split(':').collect();
        let [_name, _pid, port, password, _protocol] = fields[..] else {
            return Err(LockfileError::FieldCount(fields.len()));
        };
        Ok(Self { port: port.parse().map_err(|_| LockfileError::Port)?, password: password.to_owned() })
    }

    /// Value for the `Authorization` header: Basic auth as user `riot`.
    #[must_use]
    pub fn basic_auth(&self) -> String {
        format!("Basic {}", base64(&format!("riot:{}", self.password)))
    }

    /// Where a default Windows install keeps the lockfile.
    #[must_use]
    pub fn default_path() -> PathBuf {
        PathBuf::from(r"C:\Riot Games\League of Legends\lockfile")
    }
}

fn base64(input: &str) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let bytes = input.as_bytes();
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = chunk.iter().enumerate().fold(0u32, |acc, (i, &b)| acc | u32::from(b) << (16 - 8 * i));
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(char::from(TABLE[(n >> (18 - 6 * i) & 63) as usize]));
            } else {
                out.push('=');
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_client_lockfile() {
        let lock = Lockfile::parse("LeagueClient:21484:54011:Zm9vYmFy-secret:https\n").unwrap();
        assert_eq!(lock, Lockfile { port: 54011, password: "Zm9vYmFy-secret".into() });
    }

    #[test]
    fn rejects_malformed_lockfiles() {
        assert_eq!(Lockfile::parse("LeagueClient:1:2"), Err(LockfileError::FieldCount(3)));
        assert_eq!(Lockfile::parse("LeagueClient:1:port:pw:https"), Err(LockfileError::Port));
    }

    #[test]
    fn builds_basic_auth_for_user_riot() {
        let lock = Lockfile { port: 1, password: "pw".into() };
        assert_eq!(lock.basic_auth(), "Basic cmlvdDpwdw==");
        assert_eq!(base64("a"), "YQ==");
        assert_eq!(base64("abc"), "YWJj");
    }

    #[test]
    fn default_path_is_the_standard_install() {
        assert!(Lockfile::default_path().to_string_lossy().ends_with(r"League of Legends\lockfile"));
    }
}
