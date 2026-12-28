use chrono::DateTime;
use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuotaSnapshot {
    observed_at_ms: i64,
    groups: Vec<QuotaGroup>,
}

#[derive(Debug, Serialize)]
struct QuotaGroup {
    name: String,
    windows: Vec<QuotaWindow>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuotaWindow {
    minutes: u16,
    remaining_percent: f64,
    resets_at_ms: Option<i64>,
}

#[cfg(feature = "pulso-demo")]
pub fn demo(observed_at_ms: i64) -> QuotaSnapshot {
    let group = |name: &str, five_hours, weekly| QuotaGroup {
        name: name.into(),
        windows: vec![
            QuotaWindow {
                minutes: 300,
                remaining_percent: five_hours,
                resets_at_ms: Some(observed_at_ms + 90 * 60_000),
            },
            QuotaWindow {
                minutes: 10080,
                remaining_percent: weekly,
                resets_at_ms: Some(observed_at_ms + 2 * 86_400_000),
            },
        ],
    };
    QuotaSnapshot {
        observed_at_ms,
        groups: vec![
            group("Gemini Models", 84.0, 52.0),
            group("Claude and GPT models", 100.0, 73.0),
        ],
    }
}

#[derive(Deserialize)]
struct UsageResult {
    status: String,
    command: UsageCommand,
}

#[derive(Deserialize)]
struct UsageCommand {
    name: String,
    data: UsageData,
}

#[derive(Deserialize)]
struct UsageData {
    groups: Vec<UsageGroup>,
}

#[derive(Deserialize)]
struct UsageGroup {
    name: String,
    buckets: Vec<UsageBucket>,
}

#[derive(Deserialize)]
struct UsageBucket {
    window: String,
    remaining_fraction: Option<f64>,
    reset_time: Option<String>,
}

fn parse_usage(output: &[u8], observed_at_ms: i64) -> Option<QuotaSnapshot> {
    let result: UsageResult = serde_json::from_slice(output).ok()?;
    if result.status != "SUCCESS" || result.command.name != "usage" {
        return None;
    }
    let groups: Vec<_> = result
        .command
        .data
        .groups
        .into_iter()
        .filter_map(|group| {
            let mut windows: Vec<_> = group
                .buckets
                .into_iter()
                .filter_map(|bucket| {
                    let minutes = match bucket.window.as_str() {
                        "5h" => 300,
                        "weekly" => 10080,
                        _ => return None,
                    };
                    let fraction = bucket.remaining_fraction?;
                    if !(0.0..=1.0).contains(&fraction) {
                        return None;
                    }
                    let resets_at_ms = bucket
                        .reset_time
                        .and_then(|time| DateTime::parse_from_rfc3339(&time).ok())
                        .map(|time| time.timestamp_millis())
                        .filter(|time| *time > 0);
                    Some(QuotaWindow {
                        minutes,
                        remaining_percent: fraction * 100.0,
                        resets_at_ms,
                    })
                })
                .collect();
            windows.sort_by_key(|window| window.minutes);
            windows.dedup_by_key(|window| window.minutes);
            (!group.name.trim().is_empty() && !windows.is_empty()).then_some(QuotaGroup {
                name: group.name,
                windows,
            })
        })
        .collect();
    (!groups.is_empty()).then_some(QuotaSnapshot {
        observed_at_ms,
        groups,
    })
}

#[cfg(windows)]
pub async fn read() -> Option<QuotaSnapshot> {
    use std::{path::PathBuf, process::Stdio, time::Duration};
    use tokio::process::Command;
    use windows_sys::Win32::System::Threading::CREATE_NO_WINDOW;

    // Use the official per-user installation path, independent of the window's PATH.
    let executable = PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("agy/bin/agy.exe");
    if !executable.is_absolute() || !executable.is_file() {
        return None;
    }
    let mut command = Command::new(&executable);
    command
        .args([
            "--print",
            "/usage",
            "--output-format",
            "json",
            "--print-timeout",
            "8s",
        ])
        .current_dir(executable.parent()?)
        .env("AGY_CLI_DISABLE_AUTO_UPDATE", "true")
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .kill_on_drop(true);
    let output = tokio::time::timeout(Duration::from_secs(15), command.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    parse_usage(&output.stdout, super::now_epoch_ms())
}

#[cfg(not(windows))]
pub async fn read() -> Option<QuotaSnapshot> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_remaining_quota_for_each_group_and_ignores_missing_windows() {
        let output = br#"{"status":"SUCCESS","command":{"name":"usage","data":{"groups":[
            {"name":"Gemini Models","buckets":[
                {"window":"weekly","remaining_fraction":0.42,"reset_time":"2026-12-03T12:00:00Z"},
                {"window":"5h","remaining_fraction":0,"reset_time":"1970-01-01T00:00:00Z"}]},
            {"name":"Claude and GPT models","buckets":[
                {"window":"weekly","remaining_fraction":1},
                {"window":"5h","remaining_fraction":null},
                {"window":"daily","remaining_fraction":0.8}]},
            {"name":"Sin datos","buckets":[{"window":"5h","remaining_fraction":1.1}]}
        ]}}}"#;
        let snapshot = parse_usage(output, 123).unwrap();
        assert_eq!(snapshot.observed_at_ms, 123);
        assert_eq!(snapshot.groups.len(), 2);
        let gemini = &snapshot.groups[0].windows;
        assert_eq!(gemini[0].minutes, 300);
        assert_eq!(gemini[0].remaining_percent, 0.0);
        assert_eq!(gemini[0].resets_at_ms, None);
        assert_eq!(gemini[1].minutes, 10080);
        assert_eq!(gemini[1].remaining_percent, 42.0);
        assert!(gemini[1].resets_at_ms.is_some());
        let others = &snapshot.groups[1].windows;
        assert_eq!(others.len(), 1);
        assert_eq!(others[0].remaining_percent, 100.0);
    }

    #[test]
    fn rejects_an_unavailable_cli_result() {
        assert!(parse_usage(br#"{"status":"ERROR","response":"Sign in"}"#, 123).is_none());
        assert!(parse_usage(b"non-JSON response", 123).is_none());
    }
}
