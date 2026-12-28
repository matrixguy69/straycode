//! Which program listens at a port of this PC. An address in the output of a
//! program is only a claim: it could name the port of something else that runs
//! here. Windows knows whose port it is.

/// Something that waits for connections other programs on this PC can make.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Listener {
    pub port: u16,
    /// Reached under the newer kind of address, `[::1]`.
    pub six: bool,
    pub process: u32,
}

/// Whether what answers at this address belongs to these processes, and only
/// to them. `localhost` can mean either kind of address, so both count.
pub fn belongs(all: &[Listener], processes: &[u32], host: &str, port: u16) -> bool {
    let mut there = all.iter().filter(|l| {
        l.port == port
            && match host {
                "127.0.0.1" => !l.six,
                "[::1]" => l.six,
                _ => true,
            }
    });
    let mut any = false;
    there.all(|l| {
        any = true;
        processes.contains(&l.process)
    }) && any
}

#[cfg(windows)]
pub fn listening() -> Vec<Listener> {
    use std::mem::size_of;
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        MIB_TCP6ROW_OWNER_PID, MIB_TCPROW_OWNER_PID,
    };
    const AF_INET: u32 = 2;
    const AF_INET6: u32 = 23;
    let port = |raw: u32| u16::from_be(raw as u16);
    let mut all = Vec::new();
    // State, address, port, the other address, its port, the process.
    for r in table(AF_INET, size_of::<MIB_TCPROW_OWNER_PID>() / 4) {
        let at = r[1].to_le_bytes();
        if at[0] == 127 || at == [0; 4] {
            all.push(Listener {
                port: port(r[2]),
                six: false,
                process: r[5],
            });
        }
    }
    // Four words of address, its scope, port, the same of the other, state, process.
    for r in table(AF_INET6, size_of::<MIB_TCP6ROW_OWNER_PID>() / 4) {
        let here = r[..3] == [0; 3] && (r[3] == 0 || r[3].to_le_bytes() == [0, 0, 0, 1]);
        if here {
            all.push(Listener {
                port: port(r[5]),
                six: true,
                process: r[13],
            });
        }
    }
    all
}

/// The rows of Windows' list of programs that listen, in words of 32 bits.
#[cfg(windows)]
fn table(family: u32, long: usize) -> Vec<Vec<u32>> {
    use windows_sys::Win32::NetworkManagement::IpHelper::{
        GetExtendedTcpTable, TCP_TABLE_OWNER_PID_LISTENER,
    };
    let mut words = vec![0u32; 4_096];
    // The list can grow between asking for its size and reading it.
    for _ in 0..5 {
        let mut size = (words.len() * 4) as u32;
        // SAFETY: the buffer has the bytes `size` promises, and numbers of 32
        // bits are laid out as Windows wants them.
        let code = unsafe {
            GetExtendedTcpTable(
                words.as_mut_ptr().cast(),
                &mut size,
                0,
                family,
                TCP_TABLE_OWNER_PID_LISTENER,
                0,
            )
        };
        if code == 0 {
            let count = words[0] as usize;
            return words[1..]
                .chunks_exact(long)
                .take(count)
                .map(<[u32]>::to_vec)
                .collect();
        }
        words = vec![0; size as usize / 4 + 256];
    }
    Vec::new()
}

#[cfg(not(windows))]
pub fn listening() -> Vec<Listener> {
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_port_belongs_to_a_program_only_if_nobody_else_is_there() {
        let l = |port, six, process| Listener { port, six, process };
        let all = [l(3000, false, 7), l(5173, true, 7), l(5173, false, 9)];
        assert!(belongs(&all, &[7], "localhost", 3000));
        assert!(!belongs(&all, &[9], "localhost", 3000), "of another one");
        assert!(!belongs(&all, &[7], "localhost", 80), "nobody is there");
        assert!(!belongs(&all, &[7], "localhost", 5173), "shared");
        assert!(belongs(&all, &[7], "[::1]", 5173));
        assert!(!belongs(&all, &[7], "127.0.0.1", 5173));
        assert!(!belongs(&all, &[], "localhost", 3000));
    }

    #[cfg(windows)]
    #[test]
    fn windows_says_who_listens() {
        let me = std::process::id();
        for (home, six) in [("127.0.0.1:0", false), ("[::1]:0", true)] {
            let Ok(open) = std::net::TcpListener::bind(home) else {
                continue; // no such address on this PC
            };
            let port = open.local_addr().unwrap().port();
            let found = listening();
            assert!(
                found.contains(&Listener {
                    port,
                    six,
                    process: me
                }),
                "{home}"
            );
            drop(open);
            assert!(!listening()
                .iter()
                .any(|l| l.port == port && l.process == me));
        }
    }
}
