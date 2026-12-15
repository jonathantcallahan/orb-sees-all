/// Every command the app's windows can call. Listed, each gets a permission of its own
/// ("allow-run-cli"), and a window may call only those its capability names (capabilities/):
/// unlisted, every window could call all of them.
const COMMANDS: &[&str] = &[
    "run_cli",
    "run_cli_stream",
    "open_setup_terminal",
    "mirror_repo",
    "existing_dirs",
    "write_draft",
    "read_draft",
    "remove_draft",
    "find_checkouts",
    "checkout_root",
    "find_session",
    "read_session_progress",
    "read_tool_result",
    "list_sessions",
    "forget_run",
    "start_listening",
    "stop_listening",
    "now_playing",
    "media_control",
    "open_player",
    "cancel_run",
    "write_run_stdin",
    "close_run_stdin",
    "set_run_waiting",
    "cancel_all_runs",
    "delete_all_data",
    "publish_backlog_page",
    "backlog_page_script",
    "setup_login_command",
    "jira_request",
    "jira_save_token",
    "jira_forget_token",
    "jira_has_token",
    "fetch_page",
    "start_capture",
    "enter_orb_mode",
    "orb_ready",
    "leave_orb_mode",
    "set_orb_state",
    "orb_state",
];

fn main() {
    let attributes = tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(COMMANDS));
    if let Err(error) = tauri_build::try_build(attributes) {
        println!("{error:#}");
        std::process::exit(1);
    }
}
