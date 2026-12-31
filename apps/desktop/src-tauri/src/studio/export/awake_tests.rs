//! Tests of the time limits that leave out the sleep of the PC.

use super::awake::{awake_timeout, slept};
use std::time::Duration;

#[tokio::test]
async fn gives_the_result_or_none_after_the_limit() {
    assert_eq!(awake_timeout(Duration::from_secs(5), async { 7 }).await, Some(7));
    let never = std::future::pending::<()>();
    assert_eq!(awake_timeout(Duration::from_millis(50), never).await, None);
}

#[tokio::test]
async fn a_jump_of_the_clock_past_the_limit_does_not_end_the_wait() {
    // Blocking the thread is what a sleep looks like here: the clock goes
    // past the whole limit while nothing runs.
    let work = async {
        std::thread::sleep(Duration::from_millis(2_100));
        tokio::time::sleep(Duration::from_millis(50)).await;
        "done"
    };
    assert_eq!(awake_timeout(Duration::from_secs(2), work).await, Some("done"));
}

#[test]
fn only_a_long_gap_is_a_sleep() {
    assert!(!slept(Duration::from_millis(500)));
    assert!(!slept(Duration::from_secs(5)));
    assert!(slept(Duration::from_secs(8 * 60 * 60)));
}
