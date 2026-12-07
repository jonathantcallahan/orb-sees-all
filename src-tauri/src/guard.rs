//! A chat's guard on macOS: a PreToolUse hook that refuses commands and searches sweeping the home
//! folder, the disk, or a folder macOS guards, and starting an app's program. macOS asks the user
//! about each guarded folder a chat touches, and charges it to Mochi. Rust adds it to a chat's
//! settings (see args.rs), so the window can't hand a run a hook of its own.

/// Folders below home that macOS guards.
const GUARDED_FOLDERS: &str = r"Library|Desktop|Documents|Downloads|Music|Movies|Pictures|Library/(Containers|Group[\ ]+Containers|Mail|Messages|Safari|Mobile[\ ]+Documents|CloudStorage)";

/// Not part of a path: what may come just before or after one.
const NOT_PATH: &str = r"[^[:alnum:]_.@+*?/~-]";

/// Running the program inside an app bundle, which makes the app Mochi's for macOS.
const APP_PATTERN: &str = r"\.app/Contents/MacOS/";

const SCAN_REFUSED: &str = "Mochi blocked this: it reaches the whole home folder, the whole disk, or a folder macOS guards (Desktop, Documents, Downloads, Music, Movies, Pictures, Library and the app data in it). Touching those from a Mochi chat makes macOS ask the user to let Mochi in. Search a specific project folder, or the folders this chat was given; if you need a file somewhere else, ask the user for its exact path.";
const APP_REFUSED: &str = "Mochi blocked this: it starts an app by running the program inside its .app bundle, and macOS then asks the user to let Mochi into everything that app touches (contacts, calendars, files). Do not start apps or browsers from a chat; if something needs checking in one, ask the user.";

/// What a chat may not search or list as a whole (extended regexes, for grep -Ei: macOS paths
/// ignore case): the home folder or a guarded folder in it, /Users or /Volumes, and the whole disk
/// for a search command. A file or folder further down (~/Downloads/report.pdf) is fine.
fn scan_patterns() -> [String; 3] {
    [
        format!(r"(^|[^[:alnum:]_.@+*?/~$-])(~|\$HOME|\$\{{HOME\}}|/Users/[[:alnum:]._-]+)(/({GUARDED_FOLDERS}))?(/?\**({NOT_PATH}|$)|/\*\*)"),
        format!(r"(^|[^[:alnum:]_.@+*?/~$-])/(Users|Volumes)({NOT_PATH}|$)"),
        r"(^|[^[:alnum:]_-])(find|fd|du|rg|grep|mdfind|locate|tree)[[:space:]]([^;&|]*[[:space:]])?/([[:space:]]|$)".to_string(),
    ]
}

/// Text as one sh word, in single quotes.
fn sh_quote(text: &str) -> String {
    format!("'{}'", text.replace('\'', r"'\''"))
}

/// A PreToolUse hook's reply that refuses the call, with the reason Claude sees, quoted for sh.
fn refusal(reason: &str) -> String {
    let reply = serde_json::json!({
        "hookSpecificOutput": { "hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": reason }
    });
    sh_quote(&reply.to_string())
}

/// The hook (sh) for one tool: refuses the call when its `keys` in tool_input start an app's
/// program or sweep a guarded folder. plutil reads the JSON Claude Code passes on stdin.
fn hook_command(keys: &[&str]) -> String {
    let patterns: Vec<String> = scan_patterns().iter().map(|p| format!("-e {}", sh_quote(p))).collect();
    [
        "t=$(cat)".to_string(),
        format!(r#"s=$(for k in {}; do printf '%s\n' "$t" | /usr/bin/plutil -extract "tool_input.$k" raw -o - - 2>/dev/null; echo; done)"#, keys.join(" ")),
        format!(r#"if printf '%s\n' "$s" | grep -Eq {}; then printf '%s' {}; exit 0; fi"#, sh_quote(APP_PATTERN), refusal(APP_REFUSED)),
        format!(r#"if printf '%s\n' "$s" | grep -Eiq {}; then printf '%s' {}; exit 0; fi"#, patterns.join(" "), refusal(SCAN_REFUSED)),
    ]
    .join("; ")
}

/// The `hooks` setting for a chat: the guard on Bash, Grep and Glob.
pub fn chat_hooks() -> serde_json::Value {
    let guarded: [(&str, &[&str]); 3] = [("Bash", &["command"]), ("Grep", &["path"]), ("Glob", &["path", "pattern"])];
    serde_json::json!({
        "PreToolUse": guarded
            .iter()
            .map(|(matcher, keys)| serde_json::json!({ "matcher": matcher, "hooks": [{ "type": "command", "command": hook_command(keys) }] }))
            .collect::<Vec<_>>()
    })
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;
    use std::io::Write;
    use std::process::{Command, Stdio};

    /// Runs the real hook the way Claude Code does: the call as JSON on stdin, a refusal as JSON on stdout.
    fn decide(tool: &str, input: serde_json::Value) -> &'static str {
        let hooks = chat_hooks();
        let hook = hooks["PreToolUse"].as_array().unwrap().iter().find(|h| h["matcher"] == tool).unwrap();
        let command = hook["hooks"][0]["command"].as_str().unwrap();
        let stdin = serde_json::json!({ "cwd": "/Users/ana/Library/Application Support/com.orb.app/work", "tool_name": tool, "tool_input": input });
        let mut child = Command::new("/bin/sh").args(["-c", command]).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
        child.stdin.take().unwrap().write_all(stdin.to_string().as_bytes()).unwrap();
        let out = child.wait_with_output().unwrap();
        assert!(out.status.success());
        if out.stdout.is_empty() {
            return "allow";
        }
        let reply: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
        assert_eq!(reply["hookSpecificOutput"]["permissionDecision"], "deny");
        "deny"
    }

    fn bash(command: &str) -> &'static str {
        decide("Bash", serde_json::json!({ "command": command, "description": "d" }))
    }

    #[test]
    fn guards_bash_grep_and_glob() {
        let hooks = chat_hooks();
        let matchers: Vec<&str> = hooks["PreToolUse"].as_array().unwrap().iter().map(|h| h["matcher"].as_str().unwrap()).collect();
        assert_eq!(matchers, ["Bash", "Grep", "Glob"]);
    }

    #[test]
    fn refuses_sweeps_of_home_guarded_folders_and_the_disk() {
        for command in [
            r#"find /private/tmp /Users/ana -name "flow*.html" 2>/dev/null | head"#,
            "find '/Users/ana' -maxdepth 2",
            "ls ~",
            "cd ~ && find . -name x",
            r#"find ~/Documents -name "*.pdf""#,
            r#"grep -r foo "$HOME/Downloads/""#,
            "du -sh ${HOME}/*",
            "rg foo /Users/ana/Library",
            "ls ~/Library/Containers",
            "find / -name foo 2>/dev/null",
            "find /Users -name x",
            "find ~/desktop -name x",
            "ls /users/ana",
        ] {
            assert_eq!(bash(command), "deny", "{command}");
        }
        assert_eq!(decide("Glob", serde_json::json!({ "pattern": "**/compass-ui*", "path": "/Users/ana" })), "deny");
        assert_eq!(decide("Glob", serde_json::json!({ "pattern": "/Users/ana/**/compass-ui*" })), "deny");
        assert_eq!(decide("Grep", serde_json::json!({ "pattern": "x", "path": "/Users/ana/" })), "deny");
    }

    #[test]
    fn refuses_starting_an_apps_program() {
        assert_eq!(bash(r#"C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; "$C" --headless --screenshot"#), "deny");
    }

    #[test]
    fn lets_through_work_in_specific_folders() {
        for command in [
            "git -C /Users/ana/day-planner status",
            "ls ~/.claude/projects | head",
            r#"cd "/Users/ana/Library/Application Support/com.orb.app/work" && ls -la flow*.html"#,
            "ls ~/Downloads/report.pdf",
            r#"awk "{print \$1 / 1024}" sizes.txt"#,
            r#"echo "a/b" | tr / -"#,
            r#"find . -path "*/Library/*" -name x"#,
            r#"grep -rn "/Users/" src | head"#,
            r#"open -a "Google Chrome" https://example.com"#,
            "echo ~/day-planner",
        ] {
            assert_eq!(bash(command), "allow", "{command}");
        }
        assert_eq!(decide("Glob", serde_json::json!({ "pattern": "**/*.ts", "path": "/Users/ana/day-planner/src" })), "allow");
        assert_eq!(decide("Grep", serde_json::json!({ "pattern": r"\$HOME", "path": "/Users/ana/day-planner" })), "allow");
    }
}
