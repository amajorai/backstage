//! Keeps secrets of an agent's environment out of what the agent run hands
//! back to the window.
//!
//! An ACP agent process gets its API key in its environment
//! (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or a variable the user typed in).
//! The run's answer and its error (which includes the last lines of the
//! agent's stderr) go back to the window, where they are shown, kept in the
//! chat history and logged. A CLI that prints its key, for example in an
//! "invalid key" message, would put the key there. So every value of a
//! secret-looking variable is replaced before the text leaves Rust.

use std::collections::HashMap;

/// What stands in for a secret.
const HIDDEN: &str = "[hidden]";

/// A shorter value is not a credential, and replacing it would damage
/// ordinary text.
const MIN_SECRET_BYTES: usize = 8;

/// A variable whose name contains one of these holds a secret.
const SECRET_NAME_PARTS: &[&str] = &["KEY", "TOKEN", "SECRET", "PASSWORD", "PASSWD", "CREDENTIAL", "AUTH"];

fn is_secret_name(name: &str) -> bool {
    let upper = name.to_ascii_uppercase();
    SECRET_NAME_PARTS.iter().any(|part| upper.contains(part))
}

/// The values to hide, longest first, so a value that contains another one
/// is replaced as a whole.
fn secret_values(env: &HashMap<String, String>) -> Vec<&str> {
    let mut values: Vec<&str> = env
        .iter()
        .filter(|(name, value)| is_secret_name(name) && value.trim().len() >= MIN_SECRET_BYTES)
        .map(|(_, value)| value.trim())
        .collect();
    values.sort_by(|a, b| b.len().cmp(&a.len()).then(a.cmp(b)));
    values.dedup();
    values
}

fn hide(text: String, secrets: &[&str]) -> String {
    let mut text = text;
    for secret in secrets {
        if text.contains(secret) {
            text = text.replace(secret, HIDDEN);
        }
    }
    text
}

/// The result of an agent run with every secret of its environment replaced,
/// in the answer and in the error.
pub fn scrub(env: &HashMap<String, String>, result: Result<String, String>) -> Result<String, String> {
    let secrets = secret_values(env);
    if secrets.is_empty() {
        return result;
    }
    match result {
        Ok(text) => Ok(hide(text, &secrets)),
        Err(text) => Err(hide(text, &secrets)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Not a real key. It only has to be findable in anything that leaks it.
    const KEY: &str = "sk-ant-test-0123456789-not-a-real-key";

    fn env(pairs: &[(&str, &str)]) -> HashMap<String, String> {
        pairs
            .iter()
            .map(|(name, value)| (name.to_string(), value.to_string()))
            .collect()
    }

    #[test]
    fn a_key_printed_by_the_agent_is_hidden_in_the_error_and_in_the_answer() {
        let env = env(&[("ANTHROPIC_API_KEY", KEY)]);
        let error = format!("ACP agent error: 401\n\nAgent stderr:\ninvalid x-api-key {KEY} ({KEY})");
        let scrubbed = scrub(&env, Err(error)).unwrap_err();
        assert!(!scrubbed.contains(KEY));
        assert_eq!(
            scrubbed,
            "ACP agent error: 401\n\nAgent stderr:\ninvalid x-api-key [hidden] ([hidden])"
        );
        let answer = scrub(&env, Ok(format!("Your key is {KEY}."))).unwrap();
        assert_eq!(answer, "Your key is [hidden].");
    }

    #[test]
    fn text_without_a_secret_is_returned_unchanged() {
        let env = env(&[("OPENAI_API_KEY", KEY)]);
        assert_eq!(scrub(&env, Ok("Done.".to_string())), Ok("Done.".to_string()));
        assert_eq!(
            scrub(&env, Err("Timeout after 30s".to_string())),
            Err("Timeout after 30s".to_string())
        );
        assert_eq!(scrub(&HashMap::new(), Ok(KEY.to_string())), Ok(KEY.to_string()));
    }

    #[test]
    fn only_secret_looking_variables_are_hidden_so_ordinary_text_survives() {
        let env = env(&[
            ("ANTHROPIC_MODEL", "claude-sonnet-4-5"),
            ("HOME_DIR", "C:\\Users\\someone"),
            ("my_auth_token", "tok-0123456789"),
            ("DB_PASSWORD", "hunter2-hunter2"),
        ]);
        let text = "claude-sonnet-4-5 in C:\\Users\\someone used tok-0123456789 and hunter2-hunter2";
        assert_eq!(
            scrub(&env, Ok(text.to_string())).unwrap(),
            "claude-sonnet-4-5 in C:\\Users\\someone used [hidden] and [hidden]"
        );
    }

    #[test]
    fn short_values_are_left_alone_and_padded_values_are_matched_trimmed() {
        let env = env(&[("API_KEY", "1"), ("X_TOKEN", "short"), ("Y_TOKEN", "  padded-secret-value \n")]);
        assert_eq!(
            scrub(&env, Ok("1 short padded-secret-value".to_string())).unwrap(),
            "1 short [hidden]"
        );
    }

    #[test]
    fn a_value_that_contains_another_is_hidden_as_a_whole() {
        let env = env(&[("A_KEY", "abcdefgh"), ("B_KEY", "abcdefgh-ijklmnop")]);
        assert_eq!(
            scrub(&env, Err("saw abcdefgh-ijklmnop and abcdefgh".to_string())).unwrap_err(),
            "saw [hidden] and [hidden]"
        );
    }
}
