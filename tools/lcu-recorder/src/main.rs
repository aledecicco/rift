use std::path::PathBuf;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use lcu::lockfile::Lockfile;
use lcu_recorder::{Endpoints, record, wait_for_lockfile};

#[tokio::main]
async fn main() -> Result<(), lcu_recorder::Error> {
    let lockfile_path = std::env::var_os("RIFT_LOCKFILE").map_or_else(Lockfile::default_path, PathBuf::from);
    let out_path = std::env::args().nth(1).map_or_else(default_output, PathBuf::from);

    eprintln!("Waiting for the League client ({})…", lockfile_path.display());
    let lockfile = wait_for_lockfile(&lockfile_path, Duration::from_secs(2)).await?;
    let mut out = tokio::fs::File::create(&out_path).await?;
    eprintln!("Recording to {}. Play a champion select or a game, then close the client.", out_path.display());
    record(&Endpoints::for_client(&lockfile), &mut out).await?;
    eprintln!("The client closed. Recording saved to {}.", out_path.display());
    Ok(())
}

fn default_output() -> PathBuf {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    PathBuf::from(format!("rift-recording-{secs}.jsonl"))
}
