//! What the agent needs from a model, whoever runs it. The loop only knows this
//! file, so another provider can be added without touching the agent.

use crate::{Error, ErrorCode};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Mutex,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    System,
    User,
    Assistant,
    Tool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ToolCall {
    pub name: String,
    /// Exactly what the model sent. Nothing in it is trusted.
    pub args: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Message {
    pub role: Role,
    pub content: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub calls: Vec<ToolCall>,
    /// For `Role::Tool`: which tool answered.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool: Option<String>,
    /// Names of pictures in a user's message.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub pictures: Vec<String>,
    /// Those pictures, loaded just before sending. Never shown or saved.
    #[serde(skip)]
    pub images: Vec<crate::pictures::Image>,
}

impl Message {
    pub fn new(role: Role, content: impl Into<String>) -> Self {
        Self {
            role,
            content: content.into(),
            calls: Vec::new(),
            tool: None,
            pictures: Vec::new(),
            images: Vec::new(),
        }
    }
}

/// A tool as the model sees it. `parameters` is JSON Schema.
#[derive(Debug, Clone, Serialize)]
pub struct ToolSpec {
    /// Fixed for the app's own tools; made at run time for connectors.
    pub name: std::borrow::Cow<'static, str>,
    pub description: std::borrow::Cow<'static, str>,
    pub parameters: Value,
}

pub struct ChatRequest<'a> {
    pub model: &'a str,
    pub messages: &'a [Message],
    pub tools: &'a [ToolSpec],
    /// Tokens the model may hold at once, question and answer together.
    pub context: u64,
    /// `None` leaves it to the model.
    pub think: Option<bool>,
    /// The answer matters now, not long thoughts. Counts only where the user
    /// left `think` to the model.
    pub brief: bool,
    pub temperature: f64,
    /// Minutes the model stays in memory afterwards. Negative: for good.
    pub keep_minutes: i64,
}

/// Takes `service::model` apart. A plain name is a model in Ollama.
pub fn split(model: &str) -> (Option<&str>, &str) {
    match model.split_once("::") {
        Some((service, name)) => (Some(service), name),
        None => (None, model),
    }
}

/// The model's own name, without the service it is at.
pub fn bare(model: &str) -> &str {
    split(model).1
}

/// A piece of an answer while it is being written.
#[derive(Debug, Clone, PartialEq)]
pub enum Delta {
    Text(String),
    Thinking(String),
    /// Another model answers from here on. What came before it is void.
    Chosen {
        model: String,
        context: Option<u64>,
        local: bool,
        why: String,
    },
    /// The app waits before asking, to keep to a limit per minute that the
    /// service publishes. `ms` 0: the wait is over.
    Waiting {
        ms: u64,
        why: String,
    },
    /// A model could not answer, and another one is asked instead.
    Failed {
        model: String,
        failure: Failure,
        ms: u64,
    },
}

#[derive(Debug, Default, Clone, PartialEq)]
pub struct Reply {
    pub text: String,
    pub thinking: String,
    pub calls: Vec<ToolCall>,
    /// Counted by the provider. `None` when it did not say; never estimated here.
    pub tokens_read: Option<u64>,
    pub tokens_written: Option<u64>,
    /// How long writing took, measured by the provider.
    pub write_ms: Option<u64>,
    /// The answer hit a length limit, so it may end in the middle.
    pub cut_off: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Failure {
    /// The user pressed Stop.
    Stopped,
    NotRunning,
    ModelMissing,
    /// The connection broke in the middle of an answer.
    Interrupted,
    /// Nothing arrived for a long time.
    Silent,
    ContextTooLong,
    /// The model cannot use tools.
    NoTools,
    OutOfMemory,
    /// A service elsewhere did not answer at all.
    Unreachable,
    BadKey,
    /// The sign-in is over, or was ended at the service.
    SignInAgain,
    /// The limit of the person's own plan at the service, or the one they set
    /// there for this app. The service does not say which, nor until when.
    PlanLimit,
    NoCredit,
    /// Too many requests. Seconds until it wants to be asked again, if it said so.
    Busy {
        wait: Option<u64>,
    },
    /// The free amount is used up, the service says. Seconds until it is renewed.
    UsedUp {
        wait: Option<u64>,
    },
    /// Nobody offers this model under the user's rules about price and data.
    /// Holds what the service itself said.
    NoRoute(String),
    /// The model costs money, and the user has not agreed to that.
    Costs,
    /// The service does not want to answer this.
    Refused(String),
    /// No free model can go on. Holds the whole explanation.
    NothingFree(String),
    /// The service itself has trouble.
    Down(String),
    /// The provider could not read what the model wrote, for example a broken tool call.
    BadAnswer(String),
    Other(String),
}

/// What helps when no company may run a model. Most free models are run by
/// companies that may learn from what is sent, which the user decides.
/// What helps when a model is busy. The window finds these words to offer Free Auto.
pub const BUSY_HELP: &str = "Wait a little and continue, or use Free Auto, which moves on to another free model. Nothing was lost.";

pub const NO_ROUTE_HELP: &str = "Most free models are run by companies that may learn from your text. To use them, allow that in Settings, Services, and in your privacy settings on OpenRouter's website. Or pick another model.";

impl Failure {
    /// A short name for records. Problems of the service, not of the question,
    /// are what makes another model worth trying.
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Stopped => "stopped",
            Self::NotRunning => "not_running",
            Self::ModelMissing => "missing",
            Self::Interrupted => "interrupted",
            Self::Silent => "silent",
            Self::ContextTooLong => "too_long",
            Self::NoTools => "no_tools",
            Self::OutOfMemory => "memory",
            Self::Unreachable => "unreachable",
            Self::BadKey => "key",
            Self::SignInAgain => "signed_out",
            Self::PlanLimit => "plan_limit",
            Self::NoCredit => "credit",
            Self::Busy { .. } => "busy",
            Self::UsedUp { .. } => "used_up",
            Self::NoRoute(_) => "no_route",
            Self::Costs => "costs",
            Self::Refused(_) => "refused",
            Self::Down(_) => "down",
            Self::BadAnswer(_) => "bad_answer",
            Self::NothingFree(_) => "nothing_free",
            Self::Other(_) => "other",
        }
    }

    /// What happened and what helps, for the person using the app. `provider`
    /// is the name of the program or service that runs the model.
    pub fn explain(&self, model: &str, provider: &str) -> String {
        let model = bare(model);
        match self {
            Self::Stopped => "You stopped it.".into(),
            Self::NotRunning => {
                format!("{provider} isn't running on this PC. Start {provider}, then continue.")
            }
            Self::ModelMissing => {
                format!("{model} is no longer in {provider}. Pick another model, then continue.")
            }
            Self::Interrupted => format!("{provider} stopped answering in the middle. It may have closed or run out of memory. Check that it is running, then continue."),
            Self::Silent => format!("{model} sent nothing for a long time, so the app stopped waiting. Try again, or pick another model. On this PC, a smaller one may fit better."),
            Self::ContextTooLong => "The task no longer fits into what the model can read at once. Start a new task for the rest, or raise the limit in Settings.".into(),
            Self::NoTools => format!("{model} cannot use tools, so it cannot work on files. Pick another model."),
            Self::OutOfMemory => format!("{model} needs more memory than this PC has free. Close other programs or pick a smaller model."),
            Self::Unreachable => format!("{provider} can't be reached. Check your internet connection, then continue. Nothing was lost."),
            Self::BadKey => format!("{provider} doesn't accept the key. It may be wrong, expired or switched off. Enter it again in Settings."),
            Self::SignInAgain => format!("You are not signed in to {provider} any more. Sign in again in Settings, Services, then continue. Nothing was lost."),
            Self::PlanLimit => format!("{provider} says a usage limit is reached: the one of your plan, or the one you set there for this app. It did not say when it ends. Look at your usage there, or pick another model and continue. Nothing was lost."),
            Self::NoCredit => format!("{provider} says there is not enough credit for this. Pick a free model, or look at your account there."),
            Self::Busy { wait } => {
                let when = match wait {
                    Some(s) => format!("It can be asked again in about {}. ", span(*s)),
                    None => String::new(),
                };
                format!("{provider} says {model} gets too many requests right now. For a free model this usually means the company that runs it is overloaded, not that you did anything wrong. {when}{BUSY_HELP}")
            }
            Self::UsedUp { wait } => {
                let when = match wait {
                    Some(s) => format!("It is renewed in about {}.", span(*s)),
                    None => "It did not say when it is renewed.".into(),
                };
                format!("{provider} says your free amount is used up. {when} Pick another model and continue. Nothing was lost.")
            }
            Self::NoRoute(detail) => format!("No company at {provider} runs {model} under your rules ({provider} said: {detail}). {NO_ROUTE_HELP}"),
            Self::Costs => format!("{model} costs money, or {provider} does not say that it is free. Pick a free model, or allow paid models in Settings."),
            Self::Refused(detail) => format!("{provider} refused: {detail}"),
            Self::Down(detail) => format!("{provider} has a problem of its own: {detail}. Try again later, or pick another model and continue."),
            Self::BadAnswer(_) => format!("{model} kept sending answers that could not be read. Another model may do better."),
            Self::NothingFree(text) => text.clone(),
            Self::Other(detail) => format!("{provider} reported a problem: {detail}"),
        }
    }

    pub fn into_error(self, model: &str, provider: &str) -> Error {
        Error::new(ErrorCode::Model, self.explain(model, provider))
    }
}

/// "40 seconds", "3 minutes", "5 hours".
fn span(seconds: u64) -> String {
    let (n, unit) = match seconds {
        0..=90 => (seconds.max(1), "second"),
        91..=5400 => (seconds.div_ceil(60), "minute"),
        _ => (seconds.div_ceil(3600), "hour"),
    };
    format!("{n} {unit}{}", if n == 1 { "" } else { "s" })
}

type Hook = Box<dyn FnOnce() + Send>;

/// Set once to end a run. Whoever is waiting on something can register a way to
/// cut that wait short.
#[derive(Default)]
pub struct Stop {
    set: AtomicBool,
    hook: Mutex<Option<Hook>>,
}

impl Stop {
    pub fn is_set(&self) -> bool {
        self.set.load(Ordering::SeqCst)
    }

    pub fn stop(&self) {
        self.set.store(true, Ordering::SeqCst);
        let hook = self.hook.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(hook) = hook {
            hook();
        }
    }

    /// Runs `work`; if Stop comes meanwhile, `hook` is called to interrupt it.
    pub fn interruptible<T>(
        &self,
        hook: impl FnOnce() + Send + 'static,
        work: impl FnOnce() -> T,
    ) -> T {
        *self.hook.lock().unwrap_or_else(|e| e.into_inner()) = Some(Box::new(hook));
        // Stop may have come just before the hook was in place.
        if self.is_set() {
            self.stop();
        }
        let result = work();
        self.hook.lock().unwrap_or_else(|e| e.into_inner()).take();
        result
    }
}

pub trait Provider: Send + Sync {
    /// What the user knows it as.
    fn name(&self) -> &str;

    /// Where text may go that leaves this PC.
    fn places(&self) -> &str {
        self.name()
    }

    /// Whether the model can see pictures. `None`: nobody said.
    fn sees(&self, _model: &str) -> Option<bool> {
        None
    }

    /// Whether the model runs on this PC, so nothing leaves it.
    fn local(&self) -> bool {
        true
    }

    /// Dollars for a million tokens, read and written, if the service says so.
    fn price(&self, _model: &str) -> Option<(f64, f64)> {
        None
    }

    /// How long a question to this model would have to wait now, to keep to
    /// a limit per minute.
    fn wait(&self, _model: &str) -> std::time::Duration {
        std::time::Duration::ZERO
    }

    /// How many tokens up to `wished` this PC has the memory for. An error when
    /// starting the model could freeze the PC.
    fn room(&self, _model: &str, wished: u64) -> crate::Result<u64> {
        Ok(wished)
    }

    /// Checks that the model can be used right now and returns the longest
    /// context it states.
    fn check(&self, model: &str) -> Result<Option<u64>, Failure>;

    /// Asks once. `on` is called for every piece that arrives.
    fn chat(
        &self,
        request: &ChatRequest,
        on: &mut dyn FnMut(Delta),
        stop: &Stop,
    ) -> Result<Reply, Failure>;
}
