//! Where the upright cuts of Crit's clips are kept: beside the clip they were cut from, and
//! never outside the folder Crit films to.

use std::path::{Path, PathBuf};

/// The kinds of video file a story can be saved as.
const KINDS: [&str; 2] = ["mp4", "webm"];

/// `path` made whole when it is a file inside `folder`; `None` for any other place, however the
/// path is written.
#[must_use]
pub fn inside(folder: &Path, path: &Path) -> Option<PathBuf> {
    let (folder, path) = (folder.canonicalize().ok()?, path.canonicalize().ok()?);
    (path.is_file() && path.parent() == Some(folder.as_path())).then_some(path)
}

/// Where the story cut from `clip` is saved: `42-1.webm` becomes `42-1-story.mp4`. `None` for a
/// kind of file a story is not saved as.
#[must_use]
pub fn beside(clip: &Path, extension: &str) -> Option<PathBuf> {
    let stem = clip.file_stem()?.to_str()?;
    KINDS.contains(&extension).then(|| clip.with_file_name(format!("{stem}-story.{extension}")))
}

/// A header's value as the window escaped it with `encodeURIComponent`, so a path with any
/// letter survives being a header.
#[must_use]
pub fn unescape(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        let hex = (bytes[i] == b'%').then(|| value.get(i + 1..i + 3)).flatten();
        if let Some(byte) = hex.and_then(|h| u8::from_str_radix(h, 16).ok()) {
            out.push(byte);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_file_in_the_clips_folder_is_one_of_crits_clips() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("Crit");
        std::fs::create_dir_all(folder.join("deeper")).unwrap();
        std::fs::write(folder.join("42-1.webm"), b"clip").unwrap();
        std::fs::write(dir.path().join("secret.txt"), b"no").unwrap();
        std::fs::write(folder.join("deeper/x.webm"), b"no").unwrap();

        assert!(inside(&folder, &folder.join("42-1.webm")).is_some());
        assert_eq!(inside(&folder, &folder.join("../secret.txt")), None, "a path that climbs out");
        assert_eq!(inside(&folder, &folder.join("deeper/x.webm")), None);
        assert_eq!(inside(&folder, &folder.join("missing.webm")), None);
        assert_eq!(inside(&folder, &folder), None, "the folder itself");
    }

    #[test]
    fn a_story_is_saved_beside_its_clip_as_a_video() {
        let clip = Path::new("/videos/Crit/42-1.webm");
        assert_eq!(beside(clip, "mp4"), Some(PathBuf::from("/videos/Crit/42-1-story.mp4")));
        assert_eq!(beside(clip, "webm"), Some(PathBuf::from("/videos/Crit/42-1-story.webm")));
        assert_eq!(beside(clip, "exe"), None);
        assert_eq!(beside(clip, "../x"), None);
    }

    #[test]
    fn unescapes_a_path_sent_as_a_header() {
        assert_eq!(unescape("C%3A%5CVideos%5CCrit%5C42-1.webm"), "C:\\Videos\\Crit\\42-1.webm");
        assert_eq!(unescape("Vid%C3%A9os%2F1.webm"), "Vidéos/1.webm");
        assert_eq!(unescape("100%"), "100%");
    }
}
