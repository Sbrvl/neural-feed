//! Where the app runs from. A copy run straight from the disk image or one macOS translocated
//! (moved to a random read-only path because it was opened from Downloads) has a path that
//! won't last, so nothing that remembers the path (login item, browser link) is registered from
//! it, and the panel asks to move the app to Applications.

use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Location {
    /// A lasting path, such as /Applications.
    Settled,
    /// Gatekeeper path randomisation: .../AppTranslocation/<uuid>/d/NeuralFeed.app.
    Translocated,
    /// A mounted volume, such as the disk image.
    Volume,
}

pub fn classify(exe: &Path) -> Location {
    if exe
        .components()
        .any(|part| part.as_os_str() == "AppTranslocation")
    {
        Location::Translocated
    } else if exe.starts_with("/Volumes") {
        Location::Volume
    } else {
        Location::Settled
    }
}

/// What to do at startup about the login item and browser link, given the path they were last
/// registered with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Registration {
    /// Running from a passing path: register nothing, ask to move the app.
    Refuse,
    /// Same path as before: nothing to do.
    Current,
    /// First run or the app moved: register again from `exe` and record it.
    Renew,
}

pub fn registration(exe: &Path, recorded: Option<&Path>) -> Registration {
    if classify(exe) != Location::Settled {
        Registration::Refuse
    } else if recorded == Some(exe) {
        Registration::Current
    } else {
        Registration::Renew
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const APPLICATIONS: &str = "/Applications/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop";

    #[test]
    fn classifies_passing_paths() {
        assert_eq!(classify(Path::new(APPLICATIONS)), Location::Settled);
        assert_eq!(
            classify(Path::new(
                "/Users/me/Applications/NeuralFeed.app/Contents/MacOS/x"
            )),
            Location::Settled
        );
        assert_eq!(
            classify(Path::new(
                "/private/var/folders/ab/T/AppTranslocation/1F2E/d/NeuralFeed.app/Contents/MacOS/x"
            )),
            Location::Translocated
        );
        assert_eq!(
            classify(Path::new(
                "/Volumes/NeuralFeed/NeuralFeed.app/Contents/MacOS/x"
            )),
            Location::Volume
        );
        // A folder merely named like one is not a volume.
        assert_eq!(
            classify(Path::new("/Users/me/Volumes/x")),
            Location::Settled
        );
    }

    #[test]
    fn renews_when_the_app_moved_and_refuses_on_passing_paths() {
        let here = Path::new(APPLICATIONS);
        let before =
            Path::new("/Users/me/Downloads/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop");
        assert_eq!(registration(here, None), Registration::Renew);
        assert_eq!(registration(here, Some(before)), Registration::Renew);
        assert_eq!(registration(here, Some(here)), Registration::Current);
        let dmg = Path::new("/Volumes/NeuralFeed/NeuralFeed.app/Contents/MacOS/neuralfeed-desktop");
        assert_eq!(registration(dmg, Some(here)), Registration::Refuse);
        assert_eq!(registration(dmg, None), Registration::Refuse);
    }
}
