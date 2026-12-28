use chrono::DateTime;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub mod antigravity_quota;

const MAX_SESSIONS_PER_PROVIDER: usize = 8;
const MAX_TOTAL_SESSIONS: usize = 14;
const TAIL_BYTES: usize = 65_536;
const CODEX_ACTIVE_STALE_MS: i64 = 20 * 60 * 1000;
const ANTIGRAVITY_QUOTA_NOTE: &str =
    "Consultá las cuotas en Antigravity con /usage. Los tokens de este equipo corresponden a las últimas 24 horas.";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentsSnapshot {
    pub generated_at_ms: i64,
    pub active_count: usize,
    pub waiting_count: usize,
    pub agents: Vec<AgentSession>,
    pub limits: LimitsSummary,
    pub sources: SourcesSummary,
    pub unreadable: Vec<&'static str>,
}

impl AgentsSnapshot {
    pub fn empty(now_ms: i64) -> Self {
        Self {
            generated_at_ms: now_ms,
            active_count: 0,
            waiting_count: 0,
            agents: Vec::new(),
            limits: LimitsSummary {
                codex: None,
                antigravity: AntigravityUsage {
                    today_sessions: 0,
                    today_input_tokens: 0,
                    today_output_tokens: 0,
                    today_cache_read_tokens: 0,
                    last_model: None,
                    quota_note: ANTIGRAVITY_QUOTA_NOTE.to_string(),
                },
            },
            unreadable: vec![],
            sources: SourcesSummary {
                antigravity_present: false,
                codex_present: false,
            },
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourcesSummary {
    pub antigravity_present: bool,
    pub codex_present: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSession {
    pub id: String,
    pub provider: String,
    pub title: String,
    pub status: String,
    pub workspace: Option<String>,
    pub workspace_path: Option<String>,
    pub model: Option<String>,
    pub updated_at_ms: i64,
    pub step_count: u64,
    pub subagent_count: usize,
    pub tokens_used: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LimitsSummary {
    pub codex: Option<CodexLimits>,
    pub antigravity: AntigravityUsage,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodexLimits {
    pub plan_type: Option<String>,
    pub primary_used_percent: f64,
    pub primary_window_minutes: i64,
    pub primary_resets_at_ms: Option<i64>,
    pub secondary_used_percent: Option<f64>,
    pub secondary_window_minutes: Option<i64>,
    pub secondary_resets_at_ms: Option<i64>,
    pub credits_balance: Option<String>,
    pub credits_unlimited: bool,
    pub observed_at_ms: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AntigravityUsage {
    pub today_sessions: usize,
    pub today_input_tokens: u64,
    pub today_output_tokens: u64,
    pub today_cache_read_tokens: u64,
    pub last_model: Option<String>,
    pub quota_note: String,
}

/// Collects a strictly read-only snapshot of local Antigravity and Codex agents.
pub fn collect_local_snapshot() -> AgentsSnapshot {
    let now_ms = now_epoch_ms();
    let Some(home) = user_home_dir() else {
        return AgentsSnapshot::empty(now_ms);
    };
    collect_from_home(&home, now_ms)
}

pub fn now_epoch_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn user_home_dir() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE")
        .or_else(|| std::env::var_os("HOME"))
        .map(PathBuf::from)
}

/// Collects agents and limit summaries under an explicit home directory (testable without global env).
pub fn collect_from_home(home: &Path, now_ms: i64) -> AgentsSnapshot {
    let mut snapshot = AgentsSnapshot::empty(now_ms);
    let cutoff_24h_ms = now_ms.saturating_sub(86_400_000);

    let (ag_sessions, ag_usage, ag_present) = collect_antigravity(home, cutoff_24h_ms);
    let (cx_sessions, cx_limits, cx_present) = collect_codex(home, now_ms);

    snapshot.sources.antigravity_present = ag_present != Source::Absent;
    snapshot.sources.codex_present = cx_present != Source::Absent;
    if ag_present == Source::Unreadable {
        snapshot.unreadable.push("antigravity");
    }
    if cx_present == Source::Unreadable {
        snapshot.unreadable.push("codex");
    }
    snapshot.limits.antigravity = ag_usage;
    snapshot.limits.codex = cx_limits;

    let mut combined = Vec::with_capacity(ag_sessions.len() + cx_sessions.len());
    combined.extend(ag_sessions);
    combined.extend(cx_sessions);
    combined.sort_by(|a, b| {
        status_rank(&a.status)
            .cmp(&status_rank(&b.status))
            .then_with(|| b.updated_at_ms.cmp(&a.updated_at_ms))
    });
    combined.truncate(MAX_TOTAL_SESSIONS);

    snapshot.active_count = combined.iter().filter(|s| s.status == "running").count();
    snapshot.waiting_count = combined.iter().filter(|s| s.status == "waiting").count();
    snapshot.agents = combined;
    snapshot
}

fn status_rank(status: &str) -> u8 {
    match status {
        "running" => 0,
        "waiting" => 1,
        _ => 2,
    }
}

#[derive(PartialEq)]
enum Source {
    Absent,
    Unreadable,
    Available,
}
fn missing_or_unreadable(path: &Path) -> Source {
    if matches!(path.try_exists(), Ok(false)) {
        Source::Absent
    } else {
        Source::Unreadable
    }
}
fn open_readonly_db(path: &Path) -> Option<Connection> {
    if !path.is_file() {
        return None;
    }
    let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let conn = Connection::open_with_flags(path, flags).ok()?;
    let _ = conn.busy_timeout(Duration::from_millis(150));
    let _ = conn.execute_batch("PRAGMA query_only = ON;");
    Some(conn)
}

fn collect_antigravity(
    home: &Path,
    cutoff_24h_ms: i64,
) -> (Vec<AgentSession>, AntigravityUsage, Source) {
    let base = home.join(".gemini").join("antigravity");
    let db_path = base.join("conversation_summaries.db");
    let mut usage = AntigravityUsage {
        today_sessions: 0,
        today_input_tokens: 0,
        today_output_tokens: 0,
        today_cache_read_tokens: 0,
        last_model: None,
        quota_note: ANTIGRAVITY_QUOTA_NOTE.to_string(),
    };

    let Some(conn) = open_readonly_db(&db_path) else {
        return (Vec::new(), usage, missing_or_unreadable(&db_path));
    };

    let subagent_counts = load_antigravity_subagent_counts(&conn);

    let Ok(mut stmt) = conn.prepare(
        "SELECT
            conversation_id,
            COALESCE(NULLIF(TRIM(title), ''), 'Conversación sin título'),
            COALESCE(step_count, 0),
            COALESCE(last_modified_time, ''),
            COALESCE(workspace_uris, '[]'),
            COALESCE(status, ''),
            COALESCE(not_fully_idle, 0)
         FROM conversation_summaries
         WHERE COALESCE(parent_conversation_id, '') = ''
           AND COALESCE(nesting_depth, 0) = 0
           AND COALESCE(killed, 0) = 0
         ORDER BY last_modified_time DESC
         LIMIT ?1",
    ) else {
        return (Vec::new(), usage, Source::Unreadable);
    };

    let rows = match stmt.query_map([MAX_SESSIONS_PER_PROVIDER as i64], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, String>(5)?,
            row.get::<_, i64>(6)?,
        ))
    }) {
        Ok(rows) => rows,
        Err(_) => return (Vec::new(), usage, Source::Unreadable),
    };

    let mut sessions = Vec::new();
    for item in rows.flatten() {
        let (conv_id, title, step_count, modified_raw, workspace_uris, raw_status, not_idle) = item;
        let updated_at_ms = parse_datetime_ms(&modified_raw).unwrap_or(0);
        let (workspace, workspace_path) = extract_antigravity_workspace(&workspace_uris);

        let transcript = base
            .join("brain")
            .join(&conv_id)
            .join(".system_generated")
            .join("logs")
            .join("transcript.jsonl");
        let parsed = read_antigravity_transcript(&transcript, cutoff_24h_ms);

        if usage.last_model.is_none() {
            usage.last_model = parsed.last_model.clone();
        }
        if parsed.today_tokens > 0 {
            usage.today_sessions += 1;
            usage.today_input_tokens += parsed.today_input_tokens;
            usage.today_output_tokens += parsed.today_output_tokens;
            usage.today_cache_read_tokens += parsed.today_cache_read_tokens;
        }

        let status = match raw_status.as_str() {
            "CASCADE_RUN_STATUS_RUNNING" => "running",
            _ if not_idle == 1 => "waiting",
            _ => "idle",
        };
        let subagent_count = *subagent_counts.get(&conv_id).unwrap_or(&0);

        sessions.push(AgentSession {
            id: format!("antigravity:{conv_id}"),
            provider: "antigravity".to_string(),
            title: clean_title(&title, "Conversación sin título"),
            status: status.to_string(),
            workspace,
            workspace_path,
            model: parsed.last_model,
            updated_at_ms,
            step_count: step_count.max(0) as u64,
            subagent_count,
            tokens_used: (parsed.today_tokens > 0).then_some(parsed.today_tokens),
        });
    }

    (sessions, usage, Source::Available)
}

fn load_antigravity_subagent_counts(conn: &Connection) -> HashMap<String, usize> {
    let mut map = HashMap::new();
    let Ok(mut stmt) = conn.prepare(
        "SELECT parent_conversation_id, COUNT(*)
         FROM conversation_summaries
         WHERE COALESCE(parent_conversation_id, '') != ''
           AND COALESCE(killed, 0) = 0
         GROUP BY parent_conversation_id",
    ) else {
        return map;
    };
    let Ok(rows) = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
    }) else {
        return map;
    };
    for (parent, count) in rows.flatten() {
        if count > 0 {
            map.insert(parent, count as usize);
        }
    }
    map
}

#[derive(Default)]
struct TranscriptSummary {
    last_model: Option<String>,
    today_input_tokens: u64,
    today_output_tokens: u64,
    today_cache_read_tokens: u64,
    today_tokens: u64,
}

fn read_antigravity_transcript(path: &Path, cutoff_24h_ms: i64) -> TranscriptSummary {
    let mut out = TranscriptSummary::default();
    let Ok(content) = read_tail_text(path, TAIL_BYTES * 2) else {
        return out;
    };

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || !trimmed.contains("PLANNER_RESPONSE") {
            continue;
        }
        let Ok(value) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        if value.get("type").and_then(Value::as_str) != Some("PLANNER_RESPONSE") {
            continue;
        }
        if let Some(model) = value.get("model").and_then(Value::as_str) {
            if !model.trim().is_empty() {
                out.last_model = Some(model.trim().to_string());
            }
        }
        let is_recent_24h = value
            .get("created_at")
            .and_then(Value::as_str)
            .and_then(parse_datetime_ms)
            .map(|ms| ms >= cutoff_24h_ms)
            .unwrap_or(false);
        if is_recent_24h {
            let input = value
                .get("input_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let output = value
                .get("output_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let cache = value
                .get("cache_read_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            out.today_input_tokens += input;
            out.today_output_tokens += output;
            out.today_cache_read_tokens += cache;
            out.today_tokens += input + output;
        }
    }
    out
}

fn collect_codex(home: &Path, now_ms: i64) -> (Vec<AgentSession>, Option<CodexLimits>, Source) {
    let base = home.join(".codex");
    let db_path = base.join("state_5.sqlite");
    let Some(conn) = open_readonly_db(&db_path) else {
        return (Vec::new(), None, missing_or_unreadable(&db_path));
    };

    let Ok(mut stmt) = conn.prepare(
        "SELECT
            id,
            COALESCE(rollout_path, ''),
            COALESCE(updated_at, 0),
            COALESCE(cwd, ''),
            COALESCE(NULLIF(TRIM(name), ''), NULLIF(TRIM(title), ''), 'Hilo Codex'),
            COALESCE(tokens_used, 0),
            COALESCE(model, '')
         FROM threads
         WHERE COALESCE(archived, 0) = 0
         ORDER BY updated_at DESC
         LIMIT ?1",
    ) else {
        return (Vec::new(), None, Source::Unreadable);
    };

    let rows = match stmt.query_map([MAX_SESSIONS_PER_PROVIDER as i64], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
            row.get::<_, i64>(5)?,
            row.get::<_, String>(6)?,
        ))
    }) {
        Ok(rows) => rows,
        Err(_) => return (Vec::new(), None, Source::Unreadable),
    };

    let mut sessions = Vec::new();
    let mut latest_limits: Option<CodexLimits> = None;

    for item in rows.flatten() {
        let (thread_id, rollout_raw, updated_sec, cwd, title, tokens_used, db_model) = item;
        let updated_at_ms = normalize_epoch_ms(updated_sec);
        let rollout_path = resolve_codex_rollout_path(&base, &rollout_raw);
        let rollout_mtime_ms = rollout_path
            .as_deref()
            .and_then(file_mtime_ms)
            .unwrap_or(updated_at_ms);

        let rollout_info = rollout_path
            .as_deref()
            .map(|p| read_codex_rollout_tail(p, rollout_mtime_ms))
            .unwrap_or_default();

        if let Some(limits) = rollout_info.rate_limits {
            let replace = latest_limits
                .as_ref()
                .map(|cur| limits.observed_at_ms > cur.observed_at_ms)
                .unwrap_or(true);
            if replace {
                latest_limits = Some(limits);
            }
        }

        let effective_updated_ms = updated_at_ms.max(rollout_mtime_ms);
        let recently_active = now_ms - effective_updated_ms <= CODEX_ACTIVE_STALE_MS;
        let has_writer_lock = base
            .join("thread-writer-locks")
            .join(format!("{thread_id}.lock"))
            .is_file();

        let status = match rollout_info.last_lifecycle.as_deref() {
            Some("task_started") if recently_active => "running",
            Some("task_complete" | "turn_aborted") => "idle",
            None if has_writer_lock && (now_ms - rollout_mtime_ms <= 60 * 1000) => "running",
            _ => "idle",
        };

        let (workspace, workspace_path) = split_workspace_path(&cwd);
        let model = if !db_model.trim().is_empty() {
            Some(db_model.trim().to_string())
        } else {
            rollout_info.model
        };

        sessions.push(AgentSession {
            id: format!("codex:{thread_id}"),
            provider: "codex".to_string(),
            title: clean_title(&title, "Hilo Codex"),
            status: status.to_string(),
            workspace,
            workspace_path,
            model,
            updated_at_ms: effective_updated_ms,
            step_count: rollout_info.turns_seen,
            subagent_count: 0,
            tokens_used: (tokens_used > 0).then_some(tokens_used as u64),
        });
    }

    (sessions, latest_limits, Source::Available)
}

#[derive(Default)]
struct RolloutTailInfo {
    last_lifecycle: Option<String>,
    turns_seen: u64,
    model: Option<String>,
    rate_limits: Option<CodexLimits>,
}

fn read_codex_rollout_tail(path: &Path, fallback_observed_ms: i64) -> RolloutTailInfo {
    let mut info = RolloutTailInfo::default();
    let Ok(content) = read_tail_text(path, TAIL_BYTES) else {
        return info;
    };

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(root) = serde_json::from_str::<Value>(trimmed) else {
            continue;
        };
        let entry_type = root.get("type").and_then(Value::as_str).unwrap_or("");
        let observed_ms = root
            .get("timestamp")
            .and_then(Value::as_str)
            .and_then(parse_datetime_ms)
            .unwrap_or(fallback_observed_ms);

        let Some(payload) = root.get("payload") else {
            continue;
        };

        if entry_type == "turn_context" {
            if let Some(model) = payload.get("model").and_then(Value::as_str) {
                if !model.trim().is_empty() {
                    info.model = Some(model.trim().to_string());
                }
            }
            continue;
        }

        if entry_type != "event_msg" {
            continue;
        }

        let payload_type = payload.get("type").and_then(Value::as_str).unwrap_or("");
        match payload_type {
            "task_started" => {
                info.last_lifecycle = Some("task_started".to_string());
                info.turns_seen += 1;
            }
            "task_complete" | "turn_aborted" => {
                info.last_lifecycle = Some(payload_type.to_string());
            }
            "token_count" => {
                if let Some(parsed) = parse_codex_rate_limits(payload, observed_ms) {
                    info.rate_limits = Some(parsed);
                }
            }
            _ => {}
        }
    }

    info
}

fn parse_codex_rate_limits(payload: &Value, observed_at_ms: i64) -> Option<CodexLimits> {
    let rl = payload.get("rate_limits")?;
    let primary = rl.get("primary")?;
    let primary_used_percent = primary.get("used_percent").and_then(Value::as_f64)?;
    let primary_window_minutes = primary
        .get("window_minutes")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let primary_resets_at_ms = primary
        .get("resets_at")
        .and_then(Value::as_i64)
        .map(normalize_epoch_ms);

    let secondary = rl.get("secondary").and_then(Value::as_object);
    let secondary_used_percent = secondary
        .and_then(|s| s.get("used_percent"))
        .and_then(Value::as_f64);
    let secondary_window_minutes = secondary
        .and_then(|s| s.get("window_minutes"))
        .and_then(Value::as_i64);
    let secondary_resets_at_ms = secondary
        .and_then(|s| s.get("resets_at"))
        .and_then(Value::as_i64)
        .map(normalize_epoch_ms);

    let credits = rl.get("credits");
    let credits_unlimited = credits
        .and_then(|c| c.get("unlimited"))
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let credits_balance = credits
        .and_then(|c| c.get("balance"))
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let plan_type = rl
        .get("plan_type")
        .and_then(Value::as_str)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    Some(CodexLimits {
        plan_type,
        primary_used_percent,
        primary_window_minutes,
        primary_resets_at_ms,
        secondary_used_percent,
        secondary_window_minutes,
        secondary_resets_at_ms,
        credits_balance,
        credits_unlimited,
        observed_at_ms,
    })
}

fn resolve_codex_rollout_path(codex_home: &Path, raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let candidate = PathBuf::from(trimmed);
    if candidate.is_file() {
        return Some(candidate);
    }
    if candidate.is_relative() {
        let joined = codex_home.join(candidate);
        if joined.is_file() {
            return Some(joined);
        }
    }
    None
}

fn file_mtime_ms(path: &Path) -> Option<i64> {
    fs::metadata(path)
        .ok()?
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as i64)
}

fn read_tail_text(path: &Path, max_bytes: usize) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    let max_u64 = max_bytes as u64;
    let start = len.saturating_sub(max_u64);
    file.seek(SeekFrom::Start(start))?;
    let mut buf = Vec::with_capacity((len - start) as usize);
    file.read_to_end(&mut buf)?;
    let text = String::from_utf8_lossy(&buf);
    if start > 0 {
        if let Some(idx) = text.find('\n') {
            return Ok(text[idx + 1..].to_string());
        }
        return Ok(String::new());
    }
    Ok(text.into_owned())
}

fn normalize_epoch_ms(value: i64) -> i64 {
    if value <= 0 {
        return 0;
    }
    if value < 100_000_000_000 {
        value * 1000
    } else {
        value
    }
}

fn parse_datetime_ms(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let normalized = if trimmed.len() > 10 && trimmed.as_bytes()[10] == b' ' {
        let mut owned = trimmed.to_string();
        owned.replace_range(10..11, "T");
        owned
    } else {
        trimmed.to_string()
    };
    DateTime::parse_from_rfc3339(&normalized)
        .ok()
        .map(|dt| dt.timestamp_millis())
}

fn extract_antigravity_workspace(raw_json: &str) -> (Option<String>, Option<String>) {
    let Ok(Value::Array(items)) = serde_json::from_str::<Value>(raw_json) else {
        return (None, None);
    };
    let Some(first) = items.first().and_then(Value::as_str) else {
        return (None, None);
    };
    let decoded = decode_file_uri(first);
    split_workspace_path(&decoded)
}

fn decode_file_uri(raw: &str) -> String {
    let stripped = raw
        .trim()
        .strip_prefix("file:///")
        .or_else(|| raw.trim().strip_prefix("file://"))
        .unwrap_or(raw.trim());
    percent_decode(stripped)
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn split_workspace_path(raw: &str) -> (Option<String>, Option<String>) {
    let trimmed = raw.trim().trim_end_matches(['/', '\\']);
    if trimmed.is_empty() {
        return (None, None);
    }
    let normalized = trimmed.replace('\\', "/");
    let leaf = normalized
        .rsplit('/')
        .find(|seg| !seg.is_empty())
        .unwrap_or(&normalized)
        .to_string();
    (Some(leaf), Some(trimmed.to_string()))
}

fn clean_title(raw: &str, fallback: &str) -> String {
    let one_line = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if one_line.is_empty() {
        fallback.to_string()
    } else {
        one_line
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::UNIX_EPOCH;

    fn temp_home(name: &str) -> PathBuf {
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("weekora-agents-{name}-{stamp}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn handles_missing_directories_cleanly() {
        let home = temp_home("missing");
        let snap = collect_from_home(&home, 1_795_000_000_000);
        assert_eq!(snap.active_count, 0);
        assert_eq!(snap.waiting_count, 0);
        assert!(snap.agents.is_empty());
        assert!(!snap.sources.antigravity_present);
        assert!(!snap.sources.codex_present);
        assert!(snap.limits.codex.is_none());
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn unreadable_database_is_distinct_from_a_missing_provider() {
        let home = temp_home("unreadable");
        let root = home.join(".codex");
        fs::create_dir(&root).unwrap();
        let first = collect_from_home(&home, 1);
        assert!(first.unreadable.is_empty() && !first.sources.codex_present);
        fs::write(root.join("state_5.sqlite"), b"broken").unwrap();
        let next = collect_from_home(&home, 2);
        assert_eq!(next.unreadable, vec!["codex"]);
        assert!(next.sources.codex_present);
        fs::remove_dir_all(home).unwrap();
    }

    #[test]
    fn parses_synthetic_antigravity_and_codex_state() {
        let home = temp_home("synthetic");
        let now_ms = parse_datetime_ms("2026-11-29T15:00:00Z").unwrap();

        // Antigravity fixture
        let ag_dir = home.join(".gemini").join("antigravity");
        let ag_logs = ag_dir
            .join("brain")
            .join("conv-1")
            .join(".system_generated")
            .join("logs");
        fs::create_dir_all(&ag_logs).unwrap();

        let ag_conn = Connection::open(ag_dir.join("conversation_summaries.db")).unwrap();
        ag_conn
            .execute_batch(
                "CREATE TABLE conversation_summaries (
                    conversation_id TEXT PRIMARY KEY,
                    title TEXT,
                    step_count INTEGER,
                    last_modified_time TEXT,
                    workspace_uris TEXT,
                    status TEXT,
                    parent_conversation_id TEXT,
                    nesting_depth INTEGER,
                    not_fully_idle INTEGER,
                    killed INTEGER
                );
                INSERT INTO conversation_summaries VALUES
                  ('conv-1', 'Implementar radar', 14, '2026-11-29 14:58:00+00:00',
                   '[\"file:///d%3A/workspace/Pulso\"]', 'CASCADE_RUN_STATUS_RUNNING', '', 0, 1, 0),
                  ('sub-1', 'Subagente auditor', 3, '2026-11-29 14:58:10+00:00',
                   '[\"file:///d%3A/workspace/Pulso\"]', 'CASCADE_RUN_STATUS_RUNNING', 'conv-1', 1, 0, 0);",
            )
            .unwrap();
        drop(ag_conn);

        let transcript_line = serde_json::json!({
            "type": "PLANNER_RESPONSE",
            "created_at": "2026-11-29T12:00:00Z",
            "model": "gemini-4-neon-xhigh",
            "input_tokens": 1200,
            "output_tokens": 350,
            "cache_read_tokens": 9000
        });
        fs::write(
            ag_logs.join("transcript.jsonl"),
            format!("{transcript_line}\n"),
        )
        .unwrap();

        // Codex fixture
        let cx_dir = home.join(".codex");
        let rollout_dir = cx_dir.join("sessions").join("2026").join("11").join("29");
        fs::create_dir_all(&rollout_dir).unwrap();
        let rollout_file = rollout_dir.join("rollout-1.jsonl");
        let cx_lines = [
            serde_json::json!({
                "timestamp": "2026-11-29T14:55:00Z",
                "type": "turn_context",
                "payload": { "model": "gpt-5.4" }
            })
            .to_string(),
            serde_json::json!({
                "timestamp": "2026-11-29T14:55:01Z",
                "type": "event_msg",
                "payload": { "type": "task_started", "turn_id": "t1" }
            })
            .to_string(),
            serde_json::json!({
                "timestamp": "2026-11-29T14:55:10Z",
                "type": "event_msg",
                "payload": {
                    "type": "token_count",
                    "rate_limits": {
                        "limit_id": "codex",
                        "plan_type": "prolite",
                        "primary": { "used_percent": 12.5, "window_minutes": 10080, "resets_at": 1796000000 },
                        "credits": { "has_credits": false, "unlimited": false, "balance": "0" }
                    }
                }
            })
            .to_string(),
        ]
        .join("\n");
        fs::write(&rollout_file, format!("{cx_lines}\n")).unwrap();

        let cx_conn = Connection::open(cx_dir.join("state_5.sqlite")).unwrap();
        cx_conn
            .execute_batch(&format!(
                "CREATE TABLE threads (
                    id TEXT PRIMARY KEY,
                    rollout_path TEXT,
                    updated_at INTEGER,
                    cwd TEXT,
                    title TEXT,
                    tokens_used INTEGER,
                    archived INTEGER,
                    model TEXT,
                    name TEXT
                );
                INSERT INTO threads VALUES (
                    'cx-1', '{}', {}, 'd:\\\\workspace\\\\Pulso', 'Refactor tests', 4200, 0, NULL, 'Codex QA'
                );",
                rollout_file.display().to_string().replace('\'', "''"),
                now_ms / 1000
            ))
            .unwrap();
        drop(cx_conn);

        let snap = collect_from_home(&home, now_ms);
        assert!(snap.sources.antigravity_present);
        assert!(snap.sources.codex_present);
        assert_eq!(snap.active_count, 2);
        assert_eq!(snap.waiting_count, 0);
        assert_eq!(snap.agents.len(), 2);

        let ag = snap
            .agents
            .iter()
            .find(|a| a.provider == "antigravity")
            .unwrap();
        assert_eq!(ag.workspace.as_deref(), Some("Pulso"));
        assert_eq!(ag.subagent_count, 1);
        assert_eq!(ag.model.as_deref(), Some("gemini-4-neon-xhigh"));
        assert_eq!(snap.limits.antigravity.today_input_tokens, 1200);
        assert_eq!(snap.limits.antigravity.today_output_tokens, 350);

        let cx = snap.agents.iter().find(|a| a.provider == "codex").unwrap();
        assert_eq!(cx.title, "Codex QA");
        assert_eq!(cx.status, "running");
        assert_eq!(cx.model.as_deref(), Some("gpt-5.4"));
        let limits = snap.limits.codex.as_ref().unwrap();
        assert_eq!(limits.plan_type.as_deref(), Some("prolite"));
        assert!((limits.primary_used_percent - 12.5).abs() < 0.01);

        // Even with a lingering writer lock, a completed task stays idle.
        let locks_dir = cx_dir.join("thread-writer-locks");
        fs::create_dir_all(&locks_dir).unwrap();
        fs::write(locks_dir.join("cx-1.lock"), "1").unwrap();
        let done_event = serde_json::json!({
            "timestamp": "2026-11-29T14:59:00Z",
            "type": "event_msg",
            "payload": { "type": "task_complete", "turn_id": "t1" }
        })
        .to_string();
        fs::write(&rollout_file, format!("{cx_lines}\n{done_event}\n")).unwrap();
        let snap_after = collect_from_home(&home, now_ms);
        let cx_after = snap_after
            .agents
            .iter()
            .find(|a| a.provider == "codex")
            .unwrap();
        assert_eq!(cx_after.status, "idle");

        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn decodes_percent_encoded_workspace_uri() {
        let (leaf, full) =
            extract_antigravity_workspace(r#"["file:///d%3A/workspace/Mi%20Proyecto"]"#);
        assert_eq!(leaf.as_deref(), Some("Mi Proyecto"));
        assert_eq!(full.as_deref(), Some("d:/workspace/Mi Proyecto"));
    }
}
