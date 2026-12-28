//! Checks who signed in: the ID token of an OpenID sign-in, signed with RS256.
//!
//! The mathematics comes from Windows itself (CNG), so no extra library is
//! needed. Everything in the token is untrusted until its signature, sender,
//! receiver, time and nonce are right.

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use serde_json::Value;

const MAX: usize = 16_000;
/// Clocks are never exactly the same.
const SLACK: u64 = 120;

/// What has to be in the token.
pub struct Expected<'a> {
    pub issuer: &'a str,
    pub client: &'a str,
    pub nonce: &'a str,
    /// Seconds since 1970.
    pub now: u64,
}

#[derive(Debug, PartialEq)]
pub struct Person {
    pub subject: String,
    pub email: Option<String>,
}

fn part(text: &str) -> Option<Vec<u8>> {
    URL_SAFE_NO_PAD.decode(text).ok()
}

/// `None` for every token that is not exactly right. There is no reason in the
/// answer, because the token must not end up in a message.
pub fn check(token: &str, keys: &Value, expected: &Expected) -> Option<Person> {
    if token.len() > MAX {
        return None;
    }
    let (signed, signature) = token.rsplit_once('.')?;
    let (head, claims) = signed.split_once('.')?;
    let head: Value = serde_json::from_slice(&part(head)?).ok()?;
    // Never what the token asks for: "none" and HS256 are the known tricks.
    if head["alg"] != "RS256" {
        return None;
    }
    let signature = part(signature)?;
    let named = head["kid"].as_str();
    let fits = |k: &&Value| {
        k["kty"] == "RSA"
            && (named.is_none() || k["kid"].as_str() == named)
            && k["use"].as_str().is_none_or(|u| u == "sig")
            && k["alg"].as_str().is_none_or(|a| a == "RS256")
    };
    let good = keys["keys"].as_array()?.iter().filter(fits).any(|k| {
        let number = |name: &str| k[name].as_str().and_then(part);
        number("n")
            .zip(number("e"))
            .is_some_and(|(n, e)| verify(&n, &e, signed.as_bytes(), &signature))
    });
    if !good {
        return None;
    }
    let claims: Value = serde_json::from_slice(&part(claims)?).ok()?;
    let for_us = match &claims["aud"] {
        Value::String(one) => one == expected.client,
        Value::Array(all) => {
            all.iter().any(|a| a == expected.client)
                && (all.len() == 1 || claims["azp"] == expected.client)
        }
        _ => false,
    };
    let in_time = claims["exp"].as_u64()?.saturating_add(SLACK) > expected.now
        && claims["nbf"]
            .as_u64()
            .is_none_or(|from| from <= expected.now + SLACK);
    if claims["iss"] != expected.issuer
        || !for_us
        || !in_time
        || expected.nonce.is_empty()
        || claims["nonce"] != expected.nonce
    {
        return None;
    }
    let plain = |s: &&str| !s.is_empty() && s.len() <= 300 && !s.chars().any(char::is_control);
    Some(Person {
        subject: claims["sub"].as_str().filter(plain)?.to_string(),
        email: claims["email"].as_str().filter(plain).map(String::from),
    })
}

#[cfg(windows)]
fn verify(modulus: &[u8], exponent: &[u8], signed: &[u8], signature: &[u8]) -> bool {
    use sha2::{Digest, Sha256};
    use windows_sys::Win32::Security::Cryptography::*;
    let start = modulus.iter().take_while(|b| **b == 0).count();
    let modulus = &modulus[start..];
    // 2048 to 8192 bits. Shorter keys can be broken.
    if !(256..=1024).contains(&modulus.len())
        || !(1..=8).contains(&exponent.len())
        || signature.len() != modulus.len()
    {
        return false;
    }
    let mut blob = Vec::new();
    for n in [
        BCRYPT_RSAPUBLIC_MAGIC,
        modulus.len() as u32 * 8,
        exponent.len() as u32,
        modulus.len() as u32,
        0,
        0,
    ] {
        blob.extend_from_slice(&n.to_le_bytes());
    }
    blob.extend_from_slice(exponent);
    blob.extend_from_slice(modulus);
    let hash = Sha256::digest(signed);
    let padding = BCRYPT_PKCS1_PADDING_INFO {
        pszAlgId: BCRYPT_SHA256_ALGORITHM,
    };
    let mut key: BCRYPT_KEY_HANDLE = std::ptr::null_mut();
    // SAFETY: every buffer outlives its call and is passed with its own length;
    // the key is only used if it was made, and given back once.
    unsafe {
        if BCryptImportKeyPair(
            BCRYPT_RSA_ALG_HANDLE,
            std::ptr::null_mut(),
            BCRYPT_RSAPUBLIC_BLOB,
            &mut key,
            blob.as_ptr(),
            blob.len() as u32,
            0,
        ) != 0
        {
            return false;
        }
        let status = BCryptVerifySignature(
            key,
            std::ptr::from_ref(&padding).cast(),
            hash.as_ptr(),
            hash.len() as u32,
            signature.as_ptr(),
            signature.len() as u32,
            BCRYPT_PAD_PKCS1,
        );
        BCryptDestroyKey(key);
        status == 0
    }
}

// Keys are only kept on Windows so far, so nobody signs in elsewhere.
#[cfg(not(windows))]
fn verify(_: &[u8], _: &[u8], _: &[u8], _: &[u8]) -> bool {
    false
}

#[cfg(all(test, windows))]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;
    use sha2::{Digest, Sha256};
    use windows_sys::Win32::Security::Cryptography::*;

    /// A service that signs, played by a test.
    pub(crate) struct Signer(BCRYPT_KEY_HANDLE);
    // SAFETY: CNG allows a key to be used from any thread.
    unsafe impl Send for Signer {}
    unsafe impl Sync for Signer {}

    impl Signer {
        pub(crate) fn new() -> Self {
            let mut key = std::ptr::null_mut();
            // SAFETY: a fresh handle, checked after each call.
            unsafe {
                assert_eq!(
                    BCryptGenerateKeyPair(BCRYPT_RSA_ALG_HANDLE, &mut key, 2048, 0),
                    0
                );
                assert_eq!(BCryptFinalizeKeyPair(key, 0), 0);
            }
            Self(key)
        }

        pub(crate) fn keys(&self) -> Value {
            let mut blob = vec![0u8; 1024];
            let mut n = 0;
            // SAFETY: the buffer is passed with its length.
            let status = unsafe {
                BCryptExportKey(
                    self.0,
                    std::ptr::null_mut(),
                    BCRYPT_RSAPUBLIC_BLOB,
                    blob.as_mut_ptr(),
                    blob.len() as u32,
                    &mut n,
                    0,
                )
            };
            assert_eq!(status, 0);
            let e = u32::from_le_bytes(blob[8..12].try_into().unwrap()) as usize;
            let of = |b: &[u8]| URL_SAFE_NO_PAD.encode(b);
            json!({ "keys": [{ "kty": "RSA", "kid": "k1", "use": "sig", "alg": "RS256",
                "e": of(&blob[24..24 + e]), "n": of(&blob[24 + e..n as usize]) }] })
        }

        pub(crate) fn token(&self, head: &Value, claims: &Value) -> String {
            let of = |v: &Value| URL_SAFE_NO_PAD.encode(v.to_string());
            let signed = format!("{}.{}", of(head), of(claims));
            let hash = Sha256::digest(signed.as_bytes());
            let padding = BCRYPT_PKCS1_PADDING_INFO {
                pszAlgId: BCRYPT_SHA256_ALGORITHM,
            };
            let mut out = vec![0u8; 256];
            let mut n = 0;
            // SAFETY: every buffer is passed with its length.
            let status = unsafe {
                BCryptSignHash(
                    self.0,
                    std::ptr::from_ref(&padding).cast(),
                    hash.as_ptr(),
                    hash.len() as u32,
                    out.as_mut_ptr(),
                    out.len() as u32,
                    &mut n,
                    BCRYPT_PAD_PKCS1,
                )
            };
            assert_eq!(status, 0);
            format!("{signed}.{}", URL_SAFE_NO_PAD.encode(&out[..n as usize]))
        }
    }

    impl Drop for Signer {
        fn drop(&mut self) {
            // SAFETY: made in `new`, given back once.
            unsafe { BCryptDestroyKey(self.0) };
        }
    }

    #[test]
    fn only_the_right_token_is_believed() {
        let signer = Signer::new();
        let keys = signer.keys();
        let expected = Expected {
            issuer: "https://auth.example",
            client: "oaiapp_1",
            nonce: "n-1",
            now: 1_000_000,
        };
        let head = json!({ "alg": "RS256", "kid": "k1" });
        let right = json!({ "iss": "https://auth.example", "aud": "oaiapp_1", "sub": "user-1",
            "email": "a@b.c", "nonce": "n-1", "exp": 1_000_600 });
        let token = signer.token(&head, &right);
        assert_eq!(
            check(&token, &keys, &expected),
            Some(Person {
                subject: "user-1".into(),
                email: Some("a@b.c".into())
            })
        );
        for (name, wrong) in [
            ("iss", json!("https://evil.example")),
            ("aud", json!("oaiapp_2")),
            ("aud", json!(["oaiapp_1", "other"])),
            ("aud", Value::Null),
            ("nonce", json!("old")),
            ("nonce", Value::Null),
            ("exp", json!(999_000)),
            ("exp", json!("soon")),
            ("nbf", json!(1_009_000)),
            ("sub", json!("")),
        ] {
            let mut claims = right.clone();
            claims[name] = wrong;
            let bad = signer.token(&head, &claims);
            assert_eq!(check(&bad, &keys, &expected), None, "{name}");
        }
        // Signed by somebody else, changed afterwards, or not signed at all.
        assert_eq!(
            check(&Signer::new().token(&head, &right), &keys, &expected),
            None
        );
        let of = |v: &Value| URL_SAFE_NO_PAD.encode(v.to_string());
        let mut other = right.clone();
        other["sub"] = json!("user-2");
        let signature = token.rsplit_once('.').unwrap().1;
        for bad in [
            format!("{}.{}.{signature}", of(&head), of(&other)),
            format!("{}.{}.", of(&json!({ "alg": "none" })), of(&right)),
            signer.token(&json!({ "alg": "HS256", "kid": "k1" }), &right),
            signer.token(&json!({ "alg": "RS256", "kid": "k2" }), &right),
            "a.b".into(),
            String::new(),
            "x".repeat(MAX + 1),
        ] {
            assert_eq!(check(&bad, &keys, &expected), None);
        }
        assert_eq!(check(&token, &json!({}), &expected), None);
    }
}
