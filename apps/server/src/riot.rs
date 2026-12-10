//! The Riot Web API: routing, the API key and rate limits. The key lives only here, on the
//! server, as Riot requires; the desktop app never sees it.

use std::sync::Arc;
use std::time::Duration;

use rift_types::Region;
use serde::de::DeserializeOwned;

use crate::limit::{Limiter, Priority};

/// Longest wait on a 429 before giving up and telling the caller to retry later.
const MAX_WAIT: Duration = Duration::from_secs(10);
const RETRIES: usize = 2;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Riot API: {0}")]
    Http(#[from] reqwest::Error),
    #[error("Riot API answered {0}")]
    Status(u16),
    /// 401: Riot does not know the key.
    #[error("Riot API refused the key (401). Development keys expire after 24 hours; set a fresh RIOT_API_KEY")]
    BadKey,
    /// 403: Riot knows the key but will not serve this request, as for an expired key, a retired
    /// endpoint or one the key may not use. Carries the endpoint without its ids or names.
    #[error("Riot API forbade {0} (403): the key expired or cannot use this endpoint")]
    Forbidden(String),
    #[error("Riot API rate limit; retry in {0} s")]
    RateLimited(u64),
}

/// A regional cluster: account-v1 and match-v5 live there, not on platforms.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Cluster {
    Americas,
    Asia,
    Europe,
    Sea,
}

impl Cluster {
    const fn host(self) -> &'static str {
        match self {
            Self::Americas => "americas",
            Self::Asia => "asia",
            Self::Europe => "europe",
            Self::Sea => "sea",
        }
    }

    /// Where a platform's matches are stored.
    pub const fn for_matches(region: Region) -> Self {
        match region {
            Region::Na1 | Region::Br1 | Region::La1 | Region::La2 => Self::Americas,
            Region::Kr | Region::Jp1 => Self::Asia,
            Region::Euw1 | Region::Eun1 | Region::Me1 | Region::Tr1 | Region::Ru => Self::Europe,
            Region::Oc1 | Region::Sg2 | Region::Tw2 | Region::Vn2 => Self::Sea,
        }
    }

    /// account-v1 answers for any account on any cluster but `sea`, so use the nearest one.
    pub const fn for_accounts(region: Region) -> Self {
        match Self::for_matches(region) {
            Self::Sea => Self::Asia,
            other => other,
        }
    }
}

/// The endpoint a request went to, without the ids or names in it: `americas/riot/account/v1/accounts/by-riot-id`.
fn endpoint(host: Host, segments: &[&str]) -> String {
    let route: Vec<&str> = segments.iter().take(5).copied().collect();
    format!("{}/{}", host.name(), route.join("/"))
}

/// Which host a request goes to.
#[derive(Debug, Clone, Copy)]
pub enum Host {
    Platform(Region),
    Cluster(Cluster),
}

impl Host {
    fn name(self) -> String {
        match self {
            Self::Platform(region) => region.as_str().to_lowercase(),
            Self::Cluster(cluster) => cluster.host().to_owned(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct Riot {
    http: reqwest::Client,
    key: String,
    limiter: Arc<Limiter>,
    priority: Priority,
    /// `None` for Riot itself; a test server otherwise, reached at `{base}/{host}/...`.
    base: Option<String>,
}

impl Riot {
    /// # Errors
    /// When the HTTP client cannot be built.
    pub fn new(key: String, base: Option<String>, limiter: Arc<Limiter>) -> Result<Self, Error> {
        let http = reqwest::Client::builder()
            .user_agent(concat!("rift-server/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(10))
            .build()?;
        Ok(Self { http, key, limiter, priority: Priority::Interactive, base })
    }

    /// The same client for work nobody waits on. It shares the limits, but leaves room for lookups.
    #[must_use]
    pub fn background(&self) -> Self {
        Self { priority: Priority::Background, ..self.clone() }
    }

    fn url(&self, host: Host, segments: &[&str]) -> reqwest::Url {
        let base = match &self.base {
            Some(base) => format!("{base}/{}", host.name()),
            None => format!("https://{}.api.riotgames.com", host.name()),
        };
        // Both forms are valid absolute URLs, so parsing cannot fail.
        let mut url = reqwest::Url::parse(&base).unwrap_or_else(|_| unreachable!("valid base URL"));
        // Riot IDs hold spaces and any script, so every part is encoded as its own segment.
        url.path_segments_mut().unwrap_or_else(|()| unreachable!("http URLs have paths")).extend(segments);
        url
    }

    /// GETs `segments` from `host`. `None` on 404. Waits out short rate limits.
    ///
    /// # Errors
    /// On network failures, other error statuses, and rate limits longer than [`MAX_WAIT`].
    pub async fn get<T: DeserializeOwned>(
        &self,
        host: Host,
        segments: &[&str],
        query: &[(&str, &str)],
    ) -> Result<Option<T>, Error> {
        let url = self.url(host, segments);
        for attempt in 0..=RETRIES {
            self.limiter.acquire(&host.name(), self.priority).await;
            let response = self.http.get(url.clone()).query(query).header("X-Riot-Token", &self.key).send().await?;
            match response.status().as_u16() {
                404 => return Ok(None),
                429 => {
                    let wait = retry_after(&response);
                    if attempt == RETRIES || wait > MAX_WAIT {
                        return Err(Error::RateLimited(wait.as_secs().max(1)));
                    }
                    tracing::warn!(wait = wait.as_secs(), "Riot API rate limit");
                    tokio::time::sleep(wait).await;
                }
                200..=299 => return Ok(Some(response.json().await?)),
                401 => return Err(Error::BadKey),
                403 => return Err(Error::Forbidden(endpoint(host, segments))),
                status => return Err(Error::Status(status)),
            }
        }
        unreachable!("the last attempt always returns")
    }
}

/// Riot sends `Retry-After` in seconds. Without it, wait one second.
fn retry_after(response: &reqwest::Response) -> Duration {
    let seconds = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse().ok())
        .unwrap_or(1);
    Duration::from_secs(seconds)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use wiremock::matchers::{header, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    use super::*;

    const KEY: &str = "test-key";

    fn riot(server: &MockServer) -> Riot {
        Riot::new(KEY.into(), Some(server.uri()), Arc::new(Limiter::development())).unwrap()
    }

    #[test]
    fn platforms_route_to_their_clusters() {
        assert_eq!(Cluster::for_matches(Region::Euw1), Cluster::Europe);
        assert_eq!(Cluster::for_matches(Region::Oc1), Cluster::Sea);
        assert_eq!(Cluster::for_matches(Region::Kr), Cluster::Asia);
        assert_eq!(Cluster::for_matches(Region::La2), Cluster::Americas);
        assert_eq!(Cluster::for_accounts(Region::Vn2), Cluster::Asia, "account-v1 has no sea cluster");
        assert_eq!(Cluster::for_accounts(Region::Me1), Cluster::Europe);
    }

    #[test]
    fn production_urls_use_riot_hosts_and_encode_each_segment() {
        let riot = Riot::new(KEY.into(), None, Arc::new(Limiter::development())).unwrap();
        let url = riot.url(Host::Cluster(Cluster::Europe), &["riot", "accounts", "Hide on bush", "a/b"]);
        assert_eq!(url.as_str(), "https://europe.api.riotgames.com/riot/accounts/Hide%20on%20bush/a%2Fb");
        let url = riot.url(Host::Platform(Region::Euw1), &["lol"]);
        assert_eq!(url.as_str(), "https://euw1.api.riotgames.com/lol");
    }

    #[tokio::test]
    async fn sends_the_key_and_query_and_reads_json() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/europe/thing"))
            .and(header("X-Riot-Token", KEY))
            .and(query_param("count", "20"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "ok": true })))
            .mount(&server)
            .await;

        let got: Option<Value> =
            riot(&server).get(Host::Cluster(Cluster::Europe), &["thing"], &[("count", "20")]).await.unwrap();
        assert_eq!(got, Some(json!({ "ok": true })));
    }

    #[tokio::test]
    async fn not_found_is_none_and_other_errors_carry_the_status() {
        let server = MockServer::start().await;
        Mock::given(path("/kr/missing")).respond_with(ResponseTemplate::new(404)).mount(&server).await;
        Mock::given(path("/kr/broken")).respond_with(ResponseTemplate::new(503)).mount(&server).await;
        Mock::given(path("/kr/expired")).respond_with(ResponseTemplate::new(401)).mount(&server).await;
        Mock::given(path("/kr/lol/summoner/v4/summoners/by-puuid/someone"))
            .respond_with(ResponseTemplate::new(403))
            .mount(&server)
            .await;

        let riot = riot(&server);
        let host = Host::Platform(Region::Kr);
        assert!(riot.get::<Value>(host, &["missing"], &[]).await.unwrap().is_none());
        let err = riot.get::<Value>(host, &["broken"], &[]).await.unwrap_err();
        assert!(matches!(err, Error::Status(503)));
        assert!(!err.to_string().contains(KEY));
        let err = riot.get::<Value>(host, &["expired"], &[]).await.unwrap_err();
        assert!(matches!(err, Error::BadKey));
        assert!(!err.to_string().contains(KEY));
        let err = riot
            .get::<Value>(host, &["lol", "summoner", "v4", "summoners", "by-puuid", "someone"], &[])
            .await
            .unwrap_err();
        assert_eq!(
            err.to_string(),
            "Riot API forbade kr/lol/summoner/v4/summoners/by-puuid (403): the key expired or cannot use this endpoint"
        );
        assert!(!err.to_string().contains(KEY));
    }

    #[tokio::test]
    async fn waits_out_a_short_rate_limit_then_retries() {
        let server = MockServer::start().await;
        Mock::given(path("/kr/busy"))
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "0"))
            .up_to_n_times(1)
            .mount(&server)
            .await;
        Mock::given(path("/kr/busy")).respond_with(ResponseTemplate::new(200).set_body_json(1)).mount(&server).await;

        let got: Option<u32> = riot(&server).get(Host::Platform(Region::Kr), &["busy"], &[]).await.unwrap();
        assert_eq!(got, Some(1));
    }

    #[tokio::test]
    async fn gives_up_on_long_or_repeated_rate_limits() {
        let server = MockServer::start().await;
        Mock::given(path("/kr/long"))
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "90"))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(path("/kr/always"))
            .respond_with(ResponseTemplate::new(429).insert_header("Retry-After", "0"))
            .expect(3)
            .mount(&server)
            .await;

        let riot = riot(&server);
        let host = Host::Platform(Region::Kr);
        assert!(matches!(riot.get::<Value>(host, &["long"], &[]).await, Err(Error::RateLimited(90))));
        assert!(matches!(riot.get::<Value>(host, &["always"], &[]).await, Err(Error::RateLimited(1))));
    }
}
