//! Project sandbox, file operations, local storage and the agent.
//! Knows nothing about Tauri, so security rules can be tested without a window.

pub mod agent;
pub mod auto;
pub mod browser;
pub mod connectors;
pub mod copies;
pub mod error;
pub mod files;
pub mod fits;
pub mod git;
pub mod keys;
pub mod knobs;
pub mod mcp;
pub mod memory;
pub mod ollama;
pub mod ollama_chat;
pub mod onefile;
pub mod openai;
pub mod overview;
pub mod pace;
pub mod pictures;
pub mod preview;
pub mod prompts;
pub mod providers;
pub mod remote;
pub mod sample;
pub mod sandbox;
pub mod search;
pub mod signin;
pub mod skills;
pub mod starters;
pub mod store;
pub mod terminal;
pub mod updates;
pub mod usage;
pub mod web;

pub use error::{Error, ErrorCode, Result};
pub use sandbox::Project;
pub use store::Store;
