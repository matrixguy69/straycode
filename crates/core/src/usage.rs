//! What the agent has used and done, for the user's own overview. Stays on this PC.

use crate::{
    agent::provider::{split, Failure},
    openai::Account,
    providers::known,
    Result, Store,
};
use rusqlite::{params, OptionalExtension};
use serde::Serialize;

/// One run, as it is added up.
#[derive(Debug, Default, Clone)]
pub struct Spent {
    pub model: String,
    pub tokens_read: u64,
    pub tokens_written: u64,
    pub write_ms: u64,
    /// Without the time spent waiting for the user.
    pub work_ms: u64,
    pub edits: usize,
    pub added: usize,
    pub removed: usize,
    pub commands: usize,
    /// Another model went on with the same run.
    pub part: bool,
}

/// One question to a model.
pub struct Request<'a> {
    pub model: &'a str,
    pub task: i64,
    pub failure: Option<&'a Failure>,
    pub ms: u64,
    pub read: u64,
    pub written: u64,
    /// At the price the service names, also when a free amount covers it.
    pub dollars: f64,
}

/// How sure a number is. The interface always says which.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Source {
    /// The service said so.
    Reported,
    /// Worked out from what this app used and a published amount. Use in other
    /// apps is missing from it.
    Estimated,
}

/// How much of a free amount is gone.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Meter {
    /// 0 to 1.
    pub share: f64,
    /// Requests, when the service counts in requests.
    pub used: Option<i64>,
    pub most: Option<i64>,
    /// When it is renewed, if that is known. Milliseconds since 1970.
    pub renews: Option<i64>,
    pub source: Source,
    pub seen: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Problem {
    pub at: i64,
    pub kind: String,
    pub text: String,
}

/// One service today.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Today {
    pub service: String,
    pub requests: i64,
    pub failed: i64,
    pub tokens_read: i64,
    pub tokens_written: i64,
    pub dollars: f64,
    pub last_good: Option<i64>,
    pub last_problem: Option<Problem>,
    /// `None`: nobody knows. Never guessed.
    pub meter: Option<Meter>,
}

/// What one task has used.
#[derive(Debug, Serialize)]
pub struct TaskUse {
    pub task: i64,
    pub name: String,
    pub project: String,
    pub requests: i64,
    pub tokens_read: i64,
    pub tokens_written: i64,
    pub last: i64,
}

/// How a model did in the user's own tasks. Counted, never estimated.
#[derive(Debug, Serialize, PartialEq)]
pub struct ModelRecord {
    pub model: String,
    /// Its newest runs that came to an end by themselves, 50 at most.
    pub runs: i64,
    pub done: i64,
    /// Runs in which a test ran at the end, and how many of those passed.
    pub tested: i64,
    pub passed: i64,
    /// In the middle: half of the runs took longer.
    pub seconds: f64,
    pub tokens: i64,
}

const NOW: &str = "CAST(1000 * unixepoch('subsec') AS INTEGER)";
const DAY: i64 = 86_400_000;

fn service_of(model: &str) -> &str {
    split(model).0.unwrap_or("ollama")
}

/// One day with one model in one project.
#[derive(Debug, Serialize)]
pub struct UsageRow {
    /// Local date, for example "2026-12-20".
    pub day: String,
    pub model: String,
    pub project: String,
    pub runs: i64,
    pub requests: i64,
    pub tokens_read: i64,
    pub tokens_written: i64,
    pub write_ms: i64,
    pub work_ms: i64,
    pub edits: i64,
    pub added: i64,
    pub removed: i64,
    pub commands: i64,
}

#[derive(Debug, Serialize)]
pub struct Space {
    /// Bytes of the whole database.
    pub total: i64,
    /// Bytes of the copies kept for undo, and how many there are.
    pub copies: i64,
    pub count: i64,
    pub tasks: i64,
}

impl Store {
    pub fn add_usage(&self, project: i64, s: &Spent) -> Result<()> {
        self.db.execute(
            "INSERT INTO usage (at, model, project, tokens_read, tokens_written, write_ms, work_ms,
                                edits, added, removed, commands, part)
             SELECT CAST(1000 * unixepoch('subsec') AS INTEGER), ?2, name, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
             FROM projects WHERE id = ?1",
            params![
                project,
                s.model,
                s.tokens_read as i64,
                s.tokens_written as i64,
                s.write_ms as i64,
                s.work_ms as i64,
                s.edits as i64,
                s.added as i64,
                s.removed as i64,
                s.commands as i64,
                s.part
            ],
        )?;
        Ok(())
    }

    pub fn add_request(&self, project: i64, r: &Request) -> Result<()> {
        // Pressing Stop says nothing about the service.
        // And if nobody was left to ask, each one is written down already.
        if matches!(r.failure, Some(Failure::Stopped | Failure::NothingFree(_))) {
            return Ok(());
        }
        let service = service_of(r.model);
        let place = match service {
            "ollama" => "Ollama".to_string(),
            id => self
                .provider(id)
                .map_or_else(|_| id.to_string(), |p| p.name),
        };
        let note: Option<String> = r.failure.map(|f| {
            let text = f.explain(r.model, &place);
            text.chars().take(300).collect()
        });
        self.db.execute(
            &format!(
                "INSERT INTO requests (at, service, model, project, task, problem, note, ms,
                                       tokens_read, tokens_written, dollars)
                 SELECT {NOW}, ?2, ?3, name, ?4, ?5, ?6, ?7, ?8, ?9, ?10 FROM projects WHERE id = ?1"
            ),
            params![
                project,
                service,
                r.model,
                r.task,
                r.failure.map(Failure::kind),
                note,
                r.ms as i64,
                r.read as i64,
                r.written as i64,
                r.dollars
            ],
        )?;
        if let Some(Failure::UsedUp { wait }) = r.failure {
            self.db.execute(
                &format!(
                    "INSERT INTO meters (service, used, most, empty, renews, seen)
                     VALUES (?1, NULL, NULL, 1, {NOW} + ?2 * 1000, {NOW})
                     ON CONFLICT(service) DO UPDATE SET used = most, empty = 1,
                        renews = excluded.renews, seen = excluded.seen"
                ),
                params![service, wait.map(|s| s as i64)],
            )?;
        }
        self.db.execute(
            &format!("DELETE FROM requests WHERE at < {NOW} - 400 * {DAY}"),
            [],
        )?;
        Ok(())
    }

    /// What the service itself said about today.
    pub fn set_account(&self, service: &str, a: &Account) -> Result<()> {
        let (Some(used), Some(most)) = (a.used, a.limit) else {
            return Ok(());
        };
        self.db.execute(
            &format!(
                "INSERT INTO meters (service, used, most, empty, renews, seen)
                 VALUES (?1, ?2, ?3, ?4, NULL, {NOW})
                 ON CONFLICT(service) DO UPDATE SET used = excluded.used, most = excluded.most,
                    empty = excluded.empty, seen = excluded.seen,
                    renews = CASE WHEN meters.renews > excluded.seen THEN meters.renews END"
            ),
            params![service, used as i64, most as i64, used >= most],
        )?;
        Ok(())
    }

    /// How much of a free amount is gone, as far as anybody knows.
    pub fn meter(&self, service: &str) -> Result<Option<Meter>> {
        let now: i64 = self
            .db
            .query_row(&format!("SELECT {NOW}"), [], |r| r.get(0))?;
        type Row = (Option<i64>, Option<i64>, bool, Option<i64>, i64);
        let said: Option<Row> = self
            .db
            .query_row(
                "SELECT used, most, empty, renews, seen FROM meters WHERE service = ?1",
                [service],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .optional()?;
        // Days are counted in UTC by the services that say how they count.
        let midnight = now - now % DAY;
        if let Some((used, most, empty, renews, seen)) = said {
            let over = renews.is_some_and(|r| r <= now) || (renews.is_none() && seen < midnight);
            if empty && !over {
                return Ok(Some(Meter {
                    share: 1.0,
                    used,
                    most,
                    renews,
                    source: Source::Reported,
                    seen,
                }));
            }
            if let (Some(used), Some(most), false) = (used, most, over) {
                return Ok(Some(Meter {
                    share: (used as f64 / most.max(1) as f64).clamp(0.0, 1.0),
                    used: Some(used),
                    most: Some(most),
                    renews,
                    source: Source::Reported,
                    seen,
                }));
            }
        }
        let daily = known()
            .iter()
            .find(|k| k.id == service)
            .and_then(|k| k.daily_dollars);
        let Some(daily) = daily.filter(|d| *d > 0.0) else {
            return Ok(None);
        };
        let spent: f64 = self.db.query_row(
            "SELECT coalesce(sum(dollars), 0) FROM requests WHERE service = ?1 AND at >= ?2",
            params![service, midnight],
            |r| r.get(0),
        )?;
        Ok(Some(Meter {
            share: (spent / daily).clamp(0.0, 1.0),
            used: None,
            most: None,
            renews: Some(midnight + DAY),
            source: Source::Estimated,
            seen: now,
        }))
    }

    /// Each service that is connected or was used today. Ollama comes first.
    pub fn today(&self) -> Result<Vec<Today>> {
        let mut services = vec!["ollama".to_string()];
        services.extend(self.providers()?.into_iter().map(|p| p.id));
        services
            .into_iter()
            .map(|service| {
                let mut today = self.db.query_row(
                    "SELECT count(*), count(problem), coalesce(sum(tokens_read), 0),
                            coalesce(sum(tokens_written), 0), coalesce(sum(dollars), 0),
                            (SELECT max(at) FROM requests WHERE service = ?1 AND problem IS NULL)
                     FROM requests WHERE service = ?1 AND date(at / 1000, 'unixepoch', 'localtime')
                                                        = date('now', 'localtime')",
                    [&service],
                    |r| {
                        Ok(Today {
                            service: service.clone(),
                            requests: r.get(0)?,
                            failed: r.get(1)?,
                            tokens_read: r.get(2)?,
                            tokens_written: r.get(3)?,
                            dollars: r.get(4)?,
                            last_good: r.get(5)?,
                            last_problem: None,
                            meter: None,
                        })
                    },
                )?;
                today.last_problem = self
                    .db
                    .query_row(
                        "SELECT at, problem, coalesce(note, '') FROM requests
                         WHERE service = ?1 AND problem IS NOT NULL ORDER BY id DESC LIMIT 1",
                        [&service],
                        |r| {
                            Ok(Problem {
                                at: r.get(0)?,
                                kind: r.get(1)?,
                                text: r.get(2)?,
                            })
                        },
                    )
                    .optional()?;
                today.meter = self.meter(&service)?;
                Ok(today)
            })
            .collect()
    }

    /// The tasks that used the most in the last `days` days. Deleted ones are gone.
    pub fn task_usage(&self, days: i64) -> Result<Vec<TaskUse>> {
        let mut q = self.db.prepare(&format!(
            "SELECT t.id, coalesce(t.title, t.request), r.project, count(*),
                    sum(r.tokens_read), sum(r.tokens_written), max(r.at)
             FROM requests r JOIN tasks t ON t.id = r.task
             WHERE ?1 = 0 OR r.at >= {NOW} - ?1 * {DAY}
             GROUP BY t.id ORDER BY sum(r.tokens_read + r.tokens_written) DESC LIMIT 20"
        ))?;
        let rows = q.query_map([days.max(0)], |r| {
            let name: String = r.get(1)?;
            Ok(TaskUse {
                task: r.get(0)?,
                name: name
                    .lines()
                    .next()
                    .unwrap_or("")
                    .chars()
                    .take(200)
                    .collect(),
                project: r.get(2)?,
                requests: r.get(3)?,
                tokens_read: r.get(4)?,
                tokens_written: r.get(5)?,
                last: r.get(6)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// What the user stopped says nothing about a model, so it is left out.
    /// A fork copies runs, so the same start with the same model counts once.
    pub fn model_records(&self) -> Result<Vec<ModelRecord>> {
        let mut q = self.db.prepare(
            "SELECT model, state = 'done', json_extract(outcome_check, '$.result'),
                    (ended - started) / 1000.0,
                    coalesce(tokens_read, 0) + coalesce(tokens_written, 0)
             FROM runs WHERE state IN ('done', 'failed', 'stuck') AND ended IS NOT NULL
             GROUP BY model, started ORDER BY id DESC",
        )?;
        let rows = q.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, bool>(1)?,
                r.get::<_, Option<String>>(2)?,
                r.get::<_, f64>(3)?,
                r.get::<_, i64>(4)?,
            ))
        })?;
        let mut all: Vec<(ModelRecord, Vec<f64>, Vec<i64>)> = Vec::new();
        for row in rows {
            let (model, done, check, seconds, tokens) = row?;
            let at = match all.iter().position(|(r, ..)| r.model == model) {
                Some(at) => at,
                None => {
                    let new = ModelRecord {
                        model,
                        runs: 0,
                        done: 0,
                        tested: 0,
                        passed: 0,
                        seconds: 0.0,
                        tokens: 0,
                    };
                    all.push((new, Vec::new(), Vec::new()));
                    all.len() - 1
                }
            };
            let (record, times, sizes) = &mut all[at];
            if record.runs == 50 {
                continue;
            }
            record.runs += 1;
            record.done += i64::from(done);
            let check = check.as_deref();
            record.tested += i64::from(matches!(check, Some("passed" | "failed")));
            record.passed += i64::from(check == Some("passed"));
            times.push(seconds);
            sizes.push(tokens);
        }
        let mut out: Vec<ModelRecord> = all
            .into_iter()
            .map(|(mut record, mut times, mut sizes)| {
                times.sort_by(f64::total_cmp);
                sizes.sort_unstable();
                record.seconds = times[times.len() / 2];
                record.tokens = sizes[sizes.len() / 2];
                record
            })
            .collect();
        out.sort_by_key(|r| std::cmp::Reverse(r.runs));
        Ok(out)
    }

    pub fn usage(&self) -> Result<Vec<UsageRow>> {
        let mut q = self.db.prepare(
            "SELECT date(at / 1000, 'unixepoch', 'localtime') AS day, model, project, sum(part = 0),
                    sum(tokens_read), sum(tokens_written), sum(write_ms), sum(work_ms),
                    sum(edits), sum(added), sum(removed), sum(commands),
                    (SELECT count(*) FROM requests q WHERE q.model = usage.model
                        AND q.project = usage.project AND q.problem IS NULL
                        AND date(q.at / 1000, 'unixepoch', 'localtime')
                          = date(usage.at / 1000, 'unixepoch', 'localtime'))
             FROM usage GROUP BY day, model, project ORDER BY day DESC LIMIT 5000",
        )?;
        let rows = q.query_map([], |r| {
            Ok(UsageRow {
                day: r.get(0)?,
                model: r.get(1)?,
                project: r.get(2)?,
                runs: r.get(3)?,
                tokens_read: r.get(4)?,
                tokens_written: r.get(5)?,
                write_ms: r.get(6)?,
                work_ms: r.get(7)?,
                edits: r.get(8)?,
                added: r.get(9)?,
                removed: r.get(10)?,
                commands: r.get(11)?,
                requests: r.get(12)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn clear_usage(&self) -> Result<()> {
        self.db
            .execute_batch("DELETE FROM usage; DELETE FROM requests")?;
        Ok(())
    }

    pub fn space(&self) -> Result<Space> {
        Ok(self.db.query_row(
            "SELECT (SELECT page_count * page_size FROM pragma_page_count, pragma_page_size),
                    coalesce(sum(coalesce(length(before), 0) + coalesce(length(after), 0)), 0),
                    count(*), (SELECT count(*) FROM tasks) FROM changes",
            [],
            |r| {
                Ok(Space {
                    total: r.get(0)?,
                    copies: r.get(1)?,
                    count: r.get(2)?,
                    tasks: r.get(3)?,
                })
            },
        )?)
    }

    /// Deletes copies for undo that are older than `days`. Project files stay as
    /// they are; only undoing those old changes is no longer possible.
    pub fn clear_copies(&self, days: i64) -> Result<usize> {
        let gone = self.db.execute(
            "DELETE FROM changes WHERE state <> 'applying'
             AND created <= CAST(1000 * unixepoch('subsec') AS INTEGER) - ?1 * 86400000
             AND run_id IN (SELECT id FROM runs WHERE ended IS NOT NULL)",
            [days.max(0)],
        )?;
        self.db.execute_batch("VACUUM")?;
        Ok(gone)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_up_per_day_model_and_project() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        let run = |model: &str, read| Spent {
            model: model.into(),
            tokens_read: read,
            edits: 1,
            ..Spent::default()
        };
        for (model, read) in [("a", 5), ("a", 6), ("b", 1)] {
            s.add_usage(p, &run(model, read)).unwrap();
        }
        let mut all = s.usage().unwrap();
        all.sort_by(|x, y| x.model.cmp(&y.model));
        assert_eq!((all.len(), all[0].runs, all[0].tokens_read), (2, 2, 11));
        assert_eq!(all[0].day.len(), 10);
        s.clear_usage().unwrap();
        assert!(s.usage().unwrap().is_empty());
        let space = s.space().unwrap();
        assert!(space.total > 0 && space.copies == 0);
        assert_eq!(s.clear_copies(0).unwrap(), 0);
    }

    fn ask(service: &str, failure: Option<&'static Failure>, dollars: f64) -> Request<'static> {
        let model = match service {
            "ollama" => "m",
            "cloudflare" => "cloudflare::m",
            _ => "openrouter::m",
        };
        Request {
            model,
            task: 1,
            failure,
            ms: 5,
            read: 100,
            written: 10,
            dollars,
        }
    }

    #[test]
    fn says_what_is_left_only_when_somebody_knows() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        assert_eq!(s.meter("ollama").unwrap(), None);
        assert_eq!(s.meter("openrouter").unwrap(), None, "not asked yet");
        let account = |used| Account {
            used: Some(used),
            limit: Some(50),
            credit: None,
        };
        s.set_account("openrouter", &account(12)).unwrap();
        let m = s.meter("openrouter").unwrap().unwrap();
        assert_eq!(
            (m.used, m.most, m.source),
            (Some(12), Some(50), Source::Reported)
        );
        assert_eq!(m.renews, None, "it did not say when");

        // Cloudflare says nothing, but its free amount and prices are published.
        for _ in 0..2 {
            s.add_request(p, &ask("cloudflare", None, 0.0275)).unwrap();
        }
        let m = s.meter("cloudflare").unwrap().unwrap();
        assert!((m.share - 0.5).abs() < 0.001, "{}", m.share);
        assert_eq!((m.source, m.used), (Source::Estimated, None));
        assert!(m.renews.is_some());

        // Its own word counts more than an estimate.
        static GONE: Failure = Failure::UsedUp { wait: Some(3600) };
        s.add_request(p, &ask("cloudflare", Some(&GONE), 0.0))
            .unwrap();
        let m = s.meter("cloudflare").unwrap().unwrap();
        assert_eq!((m.share, m.source), (1.0, Source::Reported));
        // Until the time has come.
        s.db.execute(
            "UPDATE meters SET renews = 5 WHERE service = 'cloudflare'",
            [],
        )
        .unwrap();
        assert_eq!(
            s.meter("cloudflare").unwrap().unwrap().source,
            Source::Estimated
        );
        // A number from yesterday says nothing about today.
        s.db.execute(
            "UPDATE meters SET seen = 5 WHERE service = 'openrouter'",
            [],
        )
        .unwrap();
        assert_eq!(s.meter("openrouter").unwrap(), None);
    }

    #[test]
    fn today_counts_requests_and_remembers_the_last_problem() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        static OFF: Failure = Failure::NotRunning;
        static STOP: Failure = Failure::Stopped;
        for failure in [None, None, Some(&OFF), Some(&STOP)] {
            s.add_request(p, &ask("ollama", failure, 0.0)).unwrap();
        }
        let all = s.today().unwrap();
        assert_eq!((all.len(), all[0].requests, all[0].failed), (1, 3, 1));
        assert_eq!(all[0].tokens_read, 300);
        assert_eq!(all[0].last_problem.as_ref().unwrap().kind, "not_running");
        assert!(all[0].last_good.is_some());
        s.clear_usage().unwrap();
        assert_eq!(s.today().unwrap()[0].requests, 0);
    }

    #[test]
    fn a_models_record_counts_what_really_happened() {
        let t = tempfile::tempdir().unwrap();
        let s = Store::open(&t.path().join("app.db")).unwrap();
        let p = s.touch_project(t.path()).unwrap();
        let input = crate::store::TaskInput {
            request: "x".into(),
            ..Default::default()
        };
        let task = s.save_task(p, None, &input).unwrap().id;
        let add = |model: &str, state: &str, check: &str, started: i64, ms: i64| {
            s.db.execute(
                "INSERT INTO runs (task_id, state, model, mode, context, started, ended, outcome_check, tokens_read)
                 VALUES (?1, ?2, ?3, 'ask', 1, ?4, ?4 + ?5, ?6, 100)",
                rusqlite::params![task, state, model, started, ms, check],
            )
            .unwrap();
        };
        let (passed, failed, none) = (
            r#"{"result":"passed"}"#,
            r#"{"result":"failed","command":"npm test"}"#,
            r#"{"result":"nothing_changed"}"#,
        );
        add("a", "done", passed, 1, 2000);
        add("a", "stuck", failed, 2, 8000);
        add("a", "done", none, 3, 4000);
        // Stopped by the user, and a copy made by a fork: neither counts.
        add("a", "stopped", none, 4, 9000);
        add("a", "done", passed, 1, 2000);
        add("b", "failed", none, 5, 1000);
        let all = s.model_records().unwrap();
        assert_eq!(
            all[0],
            ModelRecord {
                model: "a".into(),
                runs: 3,
                done: 2,
                tested: 2,
                passed: 1,
                seconds: 4.0,
                tokens: 100,
            }
        );
        assert_eq!(
            (all[1].model.as_str(), all[1].runs, all[1].done),
            ("b", 1, 0)
        );
    }
}
