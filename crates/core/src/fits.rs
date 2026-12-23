//! Whether a model fits into this PC's memory, checked before it is started.
//!
//! Ollama starts whatever it is told to. On a PC that is short of memory,
//! Windows then moves everything to the disk and the PC freezes. A model needs
//! room for itself and for every token it may hold, and that second part can be
//! as large as the first.

use std::sync::OnceLock;

const GB: f64 = 1024.0 * 1024.0 * 1024.0;
/// Left for Windows and what is open, on top of what they use now.
const RESERVE: u64 = 500 << 20;
/// What the program that runs the model needs besides the model.
const WORK: u64 = 400 << 20;
/// Smaller graphics memory usually belongs to a chip that shares the PC's own.
const LEAST_GPU: u64 = 3 << 30;
/// Less than this is not enough for a task.
pub const LEAST: u64 = 4_096;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Pc {
    pub total: u64,
    pub free: u64,
    /// Memory of the graphics card.
    pub gpu: u64,
}

/// Bytes a model takes when it may hold `context` tokens.
pub fn need(size: u64, per_token: Option<u64>, context: u64) -> u64 {
    // Unknown: about what common models of that size take.
    let per_token = per_token.unwrap_or(size / 20_000);
    size + per_token * context + WORK
}

/// The most tokens up to `wished` that fit, or `None` when not even the least does.
pub fn context(pc: Pc, size: u64, per_token: Option<u64>, wished: u64) -> Option<u64> {
    let room = pc.free.saturating_sub(RESERVE) + pc.gpu / 100 * 85;
    let mut context = wished;
    loop {
        if need(size, per_token, context) <= room {
            return Some(context);
        }
        if context <= LEAST {
            return None;
        }
        context = (context / 2).max(LEAST);
    }
}

/// Could never fit, whatever is closed.
pub fn too_big(pc: Pc, size: u64, per_token: Option<u64>) -> bool {
    pc.total > 0 && need(size, per_token, LEAST) + 3 * RESERVE > pc.total + pc.gpu / 100 * 85
}

pub fn warning(pc: Pc, name: &str, size: u64, per_token: Option<u64>) -> String {
    format!(
        "{name} needs about {:.1} GB of memory, and this PC has {:.1} GB free of {:.0} GB. \
         Starting it could freeze the PC. Closing other programs, a smaller model or a free \
         online model helps.",
        need(size, per_token, LEAST) as f64 / GB,
        pc.free as f64 / GB,
        pc.total as f64 / GB,
    )
}

/// How things stand now. `None` when Windows does not say.
pub fn pc() -> Option<Pc> {
    // For end-to-end tests: "total,free,gpu" in GB. It changes only this check.
    if let Ok(set) = std::env::var("PATCHBAY_TEST_MEMORY") {
        let gb: Vec<f64> = set.split(',').filter_map(|n| n.parse().ok()).collect();
        if let [total, free, gpu] = gb[..] {
            let bytes = |n: f64| (n * GB) as u64;
            return Some(Pc {
                total: bytes(total),
                free: bytes(free),
                gpu: bytes(gpu),
            });
        }
    }
    let (total, free) = memory()?;
    static GPU: OnceLock<u64> = OnceLock::new();
    let gpu = *GPU.get_or_init(|| graphics().filter(|n| *n >= LEAST_GPU).unwrap_or(0));
    Some(Pc { total, free, gpu })
}

#[cfg(windows)]
fn memory() -> Option<(u64, u64)> {
    use windows_sys::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
    // SAFETY: a plain structure of numbers, for which zero is valid.
    let mut m: MEMORYSTATUSEX = unsafe { std::mem::zeroed() };
    m.dwLength = std::mem::size_of::<MEMORYSTATUSEX>() as u32;
    // SAFETY: `m` is valid and says its own size.
    (unsafe { GlobalMemoryStatusEx(&mut m) } != 0).then_some((m.ullTotalPhys, m.ullAvailPhys))
}

/// Whether Ollama computes on this card. An older AMD card has memory that
/// Ollama on Windows does not use, and counting it would let the PC freeze.
/// A card that is missing here only leads to a question too many.
fn used_by_ollama(card: &str) -> bool {
    let card = card.to_uppercase();
    let new_amd = [
        "RX 68", "RX 69", "RX 7", "RX 9", "PRO W6", "PRO W7", "PRO W9",
    ];
    card.contains("NVIDIA") || (card.contains("RADEON") && new_amd.iter().any(|n| card.contains(n)))
}

/// The largest graphics card Ollama can use, as its driver wrote it down in the registry.
#[cfg(windows)]
fn graphics() -> Option<u64> {
    (0..10)
        .filter_map(|n| {
            let key = format!(
                r"SYSTEM\CurrentControlSet\Control\Class\{{4d36e968-e325-11ce-bfc1-08002be10318}}\{n:04}"
            );
            let mut name = [0u8; 512];
            let len = registry(&key, "DriverDesc", &mut name)?;
            let name: Vec<u16> = name[..len]
                .as_chunks::<2>()
                .0
                .iter()
                .map(|b| u16::from_le_bytes(*b))
                .collect();
            let mut size = [0u8; 8];
            registry(&key, "HardwareInformation.qwMemorySize", &mut size)?;
            used_by_ollama(&String::from_utf16_lossy(&name)).then(|| u64::from_le_bytes(size))
        })
        .max()
}

/// Reads one text or number of the PC's own settings. Returns how many bytes it has.
#[cfg(windows)]
fn registry(key: &str, name: &str, into: &mut [u8]) -> Option<usize> {
    use windows_sys::Win32::System::Registry::{
        RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_QWORD, RRF_RT_REG_SZ,
    };
    let wide = |s: &str| s.encode_utf16().chain([0]).collect::<Vec<u16>>();
    let (key, name) = (wide(key), wide(name));
    let mut size = into.len() as u32;
    // SAFETY: both names end with zero, and `into` has the bytes `size` promises.
    let code = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            key.as_ptr(),
            name.as_ptr(),
            RRF_RT_REG_QWORD | RRF_RT_REG_SZ,
            std::ptr::null_mut(),
            into.as_mut_ptr().cast(),
            &mut size,
        )
    };
    (code == 0).then_some(size as usize)
}

#[cfg(not(windows))]
fn memory() -> Option<(u64, u64)> {
    None
}
#[cfg(not(windows))]
fn graphics() -> Option<u64> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const G: u64 = 1 << 30;
    fn with(total: u64, free: u64, gpu: u64) -> Pc {
        Pc { total, free, gpu }
    }
    /// Qwen3 4B: 36 layers, 8 heads of 128 for keys and values, 2 bytes each.
    const QWEN: (u64, Option<u64>) = (2_500_000_000, Some(36 * 8 * 256 * 2));

    #[test]
    fn gives_as_much_context_as_fits() {
        let (size, per) = QWEN;
        assert_eq!(
            context(with(16 * G, 12 * G, 0), size, per, 16_384),
            Some(16_384)
        );
        assert_eq!(
            context(with(8 * G, 5 * G, 0), size, per, 16_384),
            Some(8_192)
        );
        assert_eq!(
            context(with(8 * G, 4 * G, 0), size, per, 16_384),
            Some(4_096)
        );
        assert_eq!(context(with(8 * G, 2 * G, 0), size, per, 16_384), None);
        // A graphics card with room of its own.
        assert_eq!(
            context(with(8 * G, 2 * G, 8 * G), size, per, 16_384),
            Some(16_384)
        );
        // Never more than was asked for, never less than a task needs.
        assert_eq!(
            context(with(64 * G, 60 * G, 0), size, per, 4_096),
            Some(4_096)
        );
    }

    #[test]
    fn marks_only_what_can_never_fit() {
        let (size, per) = QWEN;
        assert!(!too_big(with(8 * G, G, 0), size, per));
        assert!(too_big(with(8 * G, 7 * G, 0), 14 * G, None));
        assert!(!too_big(with(8 * G, 7 * G, 24 * G), 14 * G, None));
        assert!(
            !too_big(with(0, 0, 0), 14 * G, None),
            "unknown is no reason to warn"
        );
    }

    #[test]
    fn says_it_in_numbers() {
        let text = warning(with(8 * G, G, 0), "qwen3:4b", QWEN.0, QWEN.1);
        assert!(
            text.starts_with(
                "qwen3:4b needs about 3.3 GB of memory, and this PC has 1.0 GB free of 8 GB."
            ),
            "{text}"
        );
    }

    #[test]
    fn counts_only_cards_ollama_uses() {
        for card in [
            "NVIDIA GeForce RTX 3060",
            "AMD Radeon RX 6800 XT",
            "AMD Radeon RX 7600",
        ] {
            assert!(used_by_ollama(card), "{card}");
        }
        for card in [
            "AMD Radeon RX590 GME",
            "Radeon RX 580 Series",
            "Intel(R) UHD Graphics 770",
            "AMD Radeon(TM) Graphics",
        ] {
            assert!(!used_by_ollama(card), "{card}");
        }
    }

    #[cfg(windows)]
    #[test]
    fn reads_text_from_the_registry() {
        let key = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";
        let mut name = [0u8; 512];
        let len = registry(key, "ProductName", &mut name).unwrap();
        assert!(len > 10 && name[0] == b'W');
        assert_eq!(registry(key, "NoSuchThing", &mut name), None);
    }

    #[cfg(windows)]
    #[test]
    fn windows_says_how_much_memory_there_is() {
        let (total, free) = memory().unwrap();
        assert!(total > G && free > 0 && free <= total);
    }
}
