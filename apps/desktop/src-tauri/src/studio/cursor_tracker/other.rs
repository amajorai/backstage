//! Stand-in for a system without a pointer source.

use super::Sample;

pub(super) struct PointerSource;

impl PointerSource {
    pub(super) fn open() -> Option<Self> {
        None
    }

    pub(super) fn sample(&mut self) -> Option<Sample> {
        None
    }
}
