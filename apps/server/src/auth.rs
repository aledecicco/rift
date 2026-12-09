//! Signing in with Riot (Riot Sign On, OAuth 2.0). The player's browser signs in at Riot and comes
//! back to this server, which trades the code for the player's account and gives the app a session
//! token of its own. Riot's tokens are used once, for the account, and never kept. The server keeps
//! only a hash of its own token.

use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use rift_types::{Account, RiotId, Session};
use serde::Deserialize;
use sha2::{Digest, Sha256};

/// How long a sign-in may wait for the player to finish it in their browser.
const PENDING_FOR: Duration = Duration::from_mins(10);

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Riot Sign On: {0}")]
    Http(#[from] reqwest::Error),
    #[error("Riot Sign On answered {0}")]
    Status(u16),
}

/// The server's Riot Sign On client.
#[derive(Debug, Clone)]
pub struct Rso {
    http: reqwest::Client,
    client_id: String,
    secret: String,
    redirect_uri: String,
    /// `https://auth.riotgames.com`, or a test server.
    auth_base: String,
    /// Where account-v1 answers, or a test server.
    api_base: String,
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Me {
    puuid: String,
    game_name: String,
    tag_line: String,
}

impl Rso {
    /// From `RSO_CLIENT_ID`, `RSO_CLIENT_SECRET` and `RSO_REDIRECT_URI`, the public URL of this
    /// server's callback. `None` while any is unset: signing in is then off.
    ///
    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn from_env() -> Result<Option<Self>, Error> {
        let var = |name| std::env::var(name).ok().filter(|v: &String| !v.is_empty());
        let (Some(id), Some(secret), Some(redirect)) =
            (var("RSO_CLIENT_ID"), var("RSO_CLIENT_SECRET"), var("RSO_REDIRECT_URI"))
        else {
            return Ok(None);
        };
        Self::new(
            id,
            secret,
            redirect,
            "https://auth.riotgames.com".into(),
            "https://americas.api.riotgames.com".into(),
        )
        .map(Some)
    }

    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn new(
        client_id: String,
        secret: String,
        redirect_uri: String,
        auth_base: String,
        api_base: String,
    ) -> Result<Self, Error> {
        let http = reqwest::Client::builder()
            .user_agent(concat!("rift-server/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(10))
            .build()?;
        Ok(Self { http, client_id, secret, redirect_uri, auth_base, api_base })
    }

    /// Riot's sign-in page for one sign-in.
    pub fn authorize_url(&self, state: &str) -> String {
        let mut url = reqwest::Url::parse(&format!("{}/authorize", self.auth_base))
            .unwrap_or_else(|_| unreachable!("the base is a valid URL"));
        url.query_pairs_mut()
            .append_pair("client_id", &self.client_id)
            .append_pair("redirect_uri", &self.redirect_uri)
            .append_pair("response_type", "code")
            .append_pair("scope", "openid")
            .append_pair("state", state);
        url.into()
    }

    /// The account that signed in, from the code Riot sent the browser back with.
    ///
    /// # Errors
    /// When Riot refuses the code or its API fails.
    pub async fn account(&self, code: &str) -> Result<Account, Error> {
        let mut form = reqwest::Url::parse("http://form").unwrap_or_else(|_| unreachable!("a valid URL"));
        form.query_pairs_mut()
            .append_pair("grant_type", "authorization_code")
            .append_pair("code", code)
            .append_pair("redirect_uri", &self.redirect_uri);
        let response = self
            .http
            .post(format!("{}/token", self.auth_base))
            .basic_auth(&self.client_id, Some(&self.secret))
            .header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded")
            .body(form.query().unwrap_or_default().to_owned())
            .send()
            .await?;
        let tokens: Tokens = ok(response)?.json().await?;
        let response = self
            .http
            .get(format!("{}/riot/account/v1/accounts/me", self.api_base))
            .bearer_auth(tokens.access_token)
            .send()
            .await?;
        let me: Me = ok(response)?.json().await?;
        Ok(Account { puuid: me.puuid, riot_id: RiotId { game_name: me.game_name, tag_line: me.tag_line } })
    }
}

fn ok(response: reqwest::Response) -> Result<reqwest::Response, Error> {
    if response.status().is_success() { Ok(response) } else { Err(Error::Status(response.status().as_u16())) }
}

#[derive(Debug)]
struct Pending {
    handle: String,
    started: Instant,
    session: Option<Session>,
}

/// Sign-ins the player has started and the app has not yet finished, by their OAuth `state`.
#[derive(Debug, Default)]
pub struct Logins(Mutex<HashMap<String, Pending>>);

/// Where a sign-in stands, for the app that started it.
#[derive(Debug, PartialEq, Eq)]
pub enum Finished {
    Done(Session),
    Waiting,
    Unknown,
}

impl Logins {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, Pending>> {
        let mut logins = self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        logins.retain(|_, p| p.started.elapsed() < PENDING_FOR);
        logins
    }

    /// Starts a sign-in: its OAuth `state`, and the handle the app finishes it with.
    pub fn start(&self) -> (String, String) {
        let (state, handle) = (token(), token());
        self.lock().insert(state.clone(), Pending { handle: handle.clone(), started: Instant::now(), session: None });
        (state, handle)
    }

    /// Whether the browser came back with a sign-in this server started.
    pub fn knows(&self, state: &str) -> bool {
        self.lock().contains_key(state)
    }

    /// Hands the signed-in session to the sign-in waiting on `state`.
    pub fn complete(&self, state: &str, session: Session) {
        if let Some(pending) = self.lock().get_mut(state) {
            pending.session = Some(session);
        }
    }

    /// The session, once, when the player has signed in.
    pub fn finish(&self, handle: &str) -> Finished {
        let mut logins = self.lock();
        let Some(state) = logins.iter().find(|(_, p)| p.handle == handle).map(|(s, _)| s.clone()) else {
            return Finished::Unknown;
        };
        match logins.get(&state).and_then(|p| p.session.clone()) {
            Some(session) => {
                logins.remove(&state);
                Finished::Done(session)
            }
            None => Finished::Waiting,
        }
    }
}

/// 32 random bytes, in hex.
pub fn token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).unwrap_or_else(|err| panic!("the system's random source failed: {err}"));
    hex(&bytes)
}

/// What the server keeps of a session token.
pub fn hash(token: &str) -> String {
    hex(&Sha256::digest(token.as_bytes()))
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().fold(String::with_capacity(bytes.len() * 2), |mut s, b| {
        let _ = write!(s, "{b:02x}");
        s
    })
}

/// The page the player's browser lands on after Riot.
pub fn page(message: &str) -> String {
    let escaped = message.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    format!(
        "<!doctype html><meta charset=utf-8><title>Rift</title>\
         <body style=\"font-family:system-ui;background:#111827;color:#e5e7eb;display:grid;place-items:center;height:90vh\">\
         <p>{escaped}</p>"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hands_a_session_over_once_and_only_to_its_handle() {
        let logins = Logins::default();
        let (state, handle) = logins.start();
        assert_ne!(state, handle);
        assert_eq!((state.len(), logins.knows(&state), logins.knows("other")), (64, true, false));
        assert_eq!(logins.finish(&handle), Finished::Waiting);
        assert_eq!(logins.finish(&state), Finished::Unknown, "the state is not the handle");

        let session = Session {
            token: "t".into(),
            account: Account {
                puuid: "p".into(),
                riot_id: RiotId { game_name: "Caps".into(), tag_line: "EUW".into() },
            },
        };
        logins.complete(&state, session.clone());
        logins.complete("other", session.clone());
        assert_eq!(logins.finish(&handle), Finished::Done(session));
        assert_eq!(logins.finish(&handle), Finished::Unknown);
    }

    #[test]
    fn keeps_a_hash_and_escapes_the_page() {
        assert_eq!(hash("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assert_ne!(token(), token());
        assert!(page("<b>&").contains("&lt;b&gt;&amp;"));
    }
}
